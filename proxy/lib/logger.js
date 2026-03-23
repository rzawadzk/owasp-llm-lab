// Structured logging with pino
const pino = require('pino');

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: process.env.NODE_ENV !== 'production'
    ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } }
    : undefined,
  base: { service: 'owasp-llm-proxy' },
  serializers: {
    req: (req) => ({
      method: req.method,
      url: req.url,
      ip: req.ip || req.connection?.remoteAddress,
    }),
    err: pino.stdSerializers.err,
  },
});

module.exports = logger;
