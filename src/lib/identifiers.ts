/**
 * Normalizes generator inputs into identifiers that are valid for Java packages,
 * Maven coordinates and Hyperledger Fabric channel / chaincode names.
 */

const JAVA_KEYWORDS = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const',
  'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float',
  'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native',
  'new', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'strictfp',
  'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try', 'void',
  'volatile', 'while', 'true', 'false', 'null', 'var', 'record', 'sealed', 'permits', 'yield',
]);

function sanitizeJavaSegment(segment: string): string {
  let clean = segment.replace(/[^A-Za-z0-9_$]/g, '');
  if (!clean) return '';
  if (/^[0-9]/.test(clean)) clean = `_${clean}`;
  if (JAVA_KEYWORDS.has(clean)) clean = `${clean}_`;
  return clean;
}

/** Strict check for a lower-case, dot-separated Java package name. */
export function isValidJavaPackage(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return trimmed
    .split('.')
    .every(
      (segment) =>
        /^[a-z][a-z0-9_]*$/.test(segment) && !JAVA_KEYWORDS.has(segment)
    );
}

/** Strict check for a Fabric channel name (lower-case start, no trailing dot/hyphen). */
export function isValidChannelName(raw: string): boolean {
  const trimmed = raw.trim();
  return /^[a-z][a-z0-9.-]*$/.test(trimmed) && !/[.-]$/.test(trimmed);
}

/** Strict check for a chaincode ID (lower-case start, no trailing hyphen/underscore). */
export function isValidChaincodeName(raw: string): boolean {
  const trimmed = raw.trim();
  return /^[a-z][a-z0-9_-]*$/.test(trimmed) && !/[_-]$/.test(trimmed);
}

/**
 * Returns a dotted, lower-case Java package such as `com.example.fabric`.
 * Falls back to the supplied default when nothing usable remains.
 */
export function normalizeJavaPackage(
  raw: string,
  fallback = 'com.example.fabric'
): string {
  const segments = raw
    .trim()
    .toLowerCase()
    .split('.')
    .map(sanitizeJavaSegment)
    .filter(Boolean);
  return segments.length > 0 ? segments.join('.') : fallback;
}

/**
 * Fabric channel IDs must start with a lower-case letter and contain only
 * lower-case letters, digits, dots and hyphens.
 */
export function normalizeChannelName(raw: string, fallback = 'supplychain-channel'): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9.-]/g, '');
  const prefixed = /^[a-z]/.test(cleaned) ? cleaned : cleaned ? `ch-${cleaned}` : '';
  const trimmed = prefixed.replace(/[.-]+$/, '');
  return /^[a-z][a-z0-9.-]*$/.test(trimmed) ? trimmed : fallback;
}

/**
 * Chaincode names start with a letter and continue with letters, digits, hyphens or underscores.
 */
export function normalizeChaincodeName(raw: string, fallback = 'supplychain-java'): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const prefixed = /^[a-z]/.test(cleaned) ? cleaned : cleaned ? `cc-${cleaned}` : '';
  const trimmed = prefixed.replace(/[_-]+$/, '');
  return /^[a-z][a-z0-9_-]*$/.test(trimmed) ? trimmed : fallback;
}
