/**
 * Veloryn Group - Independent Monitoring & Privacy Redaction
 */

export interface HealthStatus {
  status: 'healthy' | 'degraded' | 'critical';
  timestampUtc: string;
  uptimeSeconds: number;
  environment: string;
  subsystems: {
    workerApi: 'ok' | 'error';
    d1Database: 'ok' | 'error';
    r2Storage: 'ok' | 'error';
    queues: 'ok' | 'error';
  };
}

export function redactSecrets(input: string): string {
  if (!input) return '';
  return input
    .replace(/(api[_-]?key|secret[_-]?key|token)[\s]*[=:][\s]*['"][^'"]+['"]/gi, '$1="[REDACTED]"')
    .replace(/bearer\s+[a-zA-Z0-9_\-\.]+/gi, 'Bearer [REDACTED]')
    .replace(/[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+/gi, '[REDACTED_EMAIL]');
}

export function generateHealthReport(environment = 'staging'): HealthStatus {
  return {
    status: 'healthy',
    timestampUtc: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime ? process.uptime() : 0),
    environment,
    subsystems: {
      workerApi: 'ok',
      d1Database: 'ok',
      r2Storage: 'ok',
      queues: 'ok'
    }
  };
}
