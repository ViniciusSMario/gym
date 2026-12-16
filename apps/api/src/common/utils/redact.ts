export const REDACTED_VALUE = '[REDACTED]';

const SENSITIVE_KEY_PATTERNS = [
  'password',
  'passwordhash',
  'passwd',
  'authorization',
  'cookie',
  'setcookie',
  'refreshtoken',
  'accesstoken',
  'tokenhash',
  'secret',
  'apikey',
  'privatekey',
  'creditcard',
  'cardnumber',
  'cvv',
  'cvc',
];

const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const CONNECTION_URL_PATTERN = /\b(postgres(?:ql)?|redis|mysql|mongodb(?:\+srv)?):\/\/[^\s'"]+/gi;
const ENV_SECRET_ASSIGNMENT_PATTERN =
  /\b(DATABASE_URL|REDIS_URL|JWT_[A-Z_]*SECRET|API_KEY|SECRET_KEY|PASSWORD)=[^\s'"]+/gi;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  return SENSITIVE_KEY_PATTERNS.some(
    (pattern) => normalized === pattern || normalized.includes(pattern),
  );
}

function redactString(value: string): string {
  return value
    .replace(BEARER_PATTERN, `Bearer ${REDACTED_VALUE}`)
    .replace(ENV_SECRET_ASSIGNMENT_PATTERN, `$1=${REDACTED_VALUE}`)
    .replace(CONNECTION_URL_PATTERN, `$1://${REDACTED_VALUE}`);
}

/**
 * Redige recursivamente campos sensíveis antes de gravar em AuditLog ou emitir logs.
 * Protege contra referências circulares e limita profundidade.
 */
export function redactSensitiveData(
  input: unknown,
  maxDepth = 8,
  seen = new WeakSet<object>(),
): unknown {
  if (input === null || input === undefined) {
    return input;
  }

  if (typeof input === 'string') {
    return redactString(input);
  }

  if (typeof input === 'number' || typeof input === 'boolean') {
    return input;
  }

  if (input instanceof Date) {
    return input.toISOString();
  }

  if (maxDepth <= 0) {
    return '[MAX_DEPTH]';
  }

  if (Array.isArray(input)) {
    if (seen.has(input)) {
      return '[CIRCULAR]';
    }
    seen.add(input);
    return input.map((item) => redactSensitiveData(item, maxDepth - 1, seen));
  }

  if (typeof input === 'object') {
    if (seen.has(input)) {
      return '[CIRCULAR]';
    }
    seen.add(input);

    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (isSensitiveKey(key)) {
        result[key] = REDACTED_VALUE;
      } else {
        result[key] = redactSensitiveData(value, maxDepth - 1, seen);
      }
    }
    return result;
  }

  return String(input);
}
