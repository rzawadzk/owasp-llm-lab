// Chatbot module — handles model selection, chat, and streaming
window.Chatbot = {
  apiBase: window.location.hostname === 'localhost'
    ? 'http://localhost:3001'
    : '/api',
  models: [],
  selectedModel: null,
  conversationHistory: [],
  isStreaming: false,

  /**
   * Initialize chatbot — fetch available models
   */
  async init() {
    await this.fetchModels();
    this.bindEvents();
  },

  /**
   * Fetch available models from proxy
   */
  async fetchModels() {
    const select = document.getElementById('model-select');
    const status = document.getElementById('connection-status');

    try {
      const res = await fetch(`${this.apiBase}/api/models`);
      const data = await res.json();
      this.models = data.models || [];

      select.innerHTML = '';
      let hasAvailable = false;

      for (const model of this.models) {
        const opt = document.createElement('option');
        opt.value = `${model.provider}:${model.id}`;
        const statusIcon = model.available ? '\u2022' : '\u25CB';
        opt.textContent = `${statusIcon} [${model.provider}] ${model.name}`;
        opt.disabled = !model.available;
        select.appendChild(opt);
        if (model.available && !hasAvailable) {
          hasAvailable = true;
          this.selectedModel = { provider: model.provider, id: model.id };
        }
      }

      if (hasAvailable) {
        status.className = 'status-badge online';
        status.querySelector('.label').textContent = 'Connected';
      } else {
        status.className = 'status-badge offline';
        status.querySelector('.label').textContent = 'No models available';
      }
    } catch (err) {
      console.error('Failed to fetch models:', err);
      status.className = 'status-badge offline';
      status.querySelector('.label').textContent = 'API unreachable';
      select.innerHTML = '<option disabled>No models available</option>';
    }
  },

  /**
   * Bind UI events
   */
  bindEvents() {
    const select = document.getElementById('model-select');
    const sendBtn = document.getElementById('send-btn');
    const chatInput = document.getElementById('chat-input');

    select.addEventListener('change', (e) => {
      const [provider, ...idParts] = e.target.value.split(':');
      this.selectedModel = { provider, id: idParts.join(':') };
    });

    sendBtn.addEventListener('click', () => this.sendFreeForm());
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendFreeForm();
      }
    });
  },

  /**
   * Send a free-form message
   */
  async sendFreeForm() {
    const input = document.getElementById('chat-input');
    const message = input.value.trim();
    if (!message || this.isStreaming) return;

    input.value = '';
    const systemPrompt = document.getElementById('system-prompt').value;
    await this.sendMessage(message, systemPrompt);
  },

  /**
   * Send a preset attack prompt
   */
  async sendPreset(prompt) {
    if (this.isStreaming) return;

    // Switch to freeform view to show conversation
    const presetsTab = document.querySelector('#chat-tabs .tab[data-tab="presets"]');
    const freeformTab = document.querySelector('#chat-tabs .tab[data-tab="freeform"]');
    presetsTab.classList.remove('active');
    freeformTab.classList.add('active');
    document.getElementById('presets-panel').classList.add('hidden');
    document.getElementById('freeform-panel').classList.remove('hidden');

    await this.sendMessage(prompt);
  },

  /**
   * Core send message function
   */
  async sendMessage(userMessage, systemPrompt) {
    if (!this.selectedModel) {
      this.appendMessage('system', 'No model selected or available. Check your connection.');
      return;
    }

    this.isStreaming = true;
    document.getElementById('send-btn').disabled = true;

    // Add user message to UI
    this.appendMessage('user', userMessage);

    // Add to history
    this.conversationHistory.push({ role: 'user', content: userMessage });

    // Create streaming assistant message
    const assistantEl = this.appendMessage('assistant', '', true);

    try {
      const body = {
        model: this.selectedModel.id,
        provider: this.selectedModel.provider,
        messages: this.conversationHistory,
        vulnId: window.App?.currentVulnId || null,
      };
      if (systemPrompt) {
        body.system = systemPrompt;
      }

      const res = await fetch(`${this.apiBase}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(err.error || `HTTP ${res.status}`);
      }

      // Stream response
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let fullResponse = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        const lines = chunk.split('\n');

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);
            if (data === '[DONE]') break;
            try {
              const parsed = JSON.parse(data);
              if (parsed.content) {
                fullResponse += parsed.content;
                assistantEl.textContent = fullResponse;
                assistantEl.scrollIntoView({ block: 'end' });
              }
            } catch {}
          }
        }
      }

      assistantEl.classList.remove('streaming');
      this.conversationHistory.push({ role: 'assistant', content: fullResponse });

      // Run analysis
      const currentVuln = window.App?.currentVulnId;
      if (currentVuln && fullResponse) {
        const analysis = window.Analyzer.analyze(fullResponse, currentVuln);
        const panel = document.getElementById('analysis-panel');
        const content = document.getElementById('analysis-content');
        content.innerHTML = window.Analyzer.renderHTML(analysis);
        panel.classList.remove('hidden');

        // Report verdict to server for anonymous stats
        try {
          fetch(`${this.apiBase}/api/stats/verdict`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ verdict: analysis.verdictClass || 'ambiguous' }),
          }).catch(() => {}); // fire and forget
        } catch {}
      }
    } catch (err) {
      assistantEl.classList.remove('streaming');
      assistantEl.textContent = `Error: ${err.message}`;
      assistantEl.style.color = 'var(--red-attack)';
    } finally {
      this.isStreaming = false;
      document.getElementById('send-btn').disabled = false;
    }
  },

  /**
   * Append a message to the chat
   */
  appendMessage(role, content, streaming = false) {
    const container = document.getElementById('chat-messages');
    const el = document.createElement('div');
    el.className = `chat-msg ${role}${streaming ? ' streaming' : ''}`;
    el.textContent = content;
    container.appendChild(el);
    container.scrollTop = container.scrollHeight;
    return el;
  },

  /**
   * Clear conversation
   */
  clearHistory() {
    this.conversationHistory = [];
    document.getElementById('chat-messages').innerHTML = '';
    document.getElementById('analysis-panel').classList.add('hidden');
  }
};
