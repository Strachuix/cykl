function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

export async function hashPin(pin: string, salt?: string): Promise<{ salt: string; hash: string }> {
  if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN musi zawierać od 4 do 6 cyfr.');
  if (!crypto.subtle) throw new Error('Ta przeglądarka nie obsługuje bezpiecznego szyfrowania PIN-u.');
  const saltValue = salt ?? toBase64(crypto.getRandomValues(new Uint8Array(16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    salt: Uint8Array.from(atob(saltValue), (character) => character.charCodeAt(0)),
    iterations: 120_000,
    hash: 'SHA-256',
  }, key, 256);
  return { salt: saltValue, hash: toBase64(new Uint8Array(bits)) };
}

export async function verifyPin(pin: string, salt: string, expectedHash: string): Promise<boolean> {
  const actual = await hashPin(pin, salt);
  if (actual.hash.length !== expectedHash.length) return false;
  let difference = 0;
  for (let index = 0; index < actual.hash.length; index += 1) {
    difference |= actual.hash.charCodeAt(index) ^ expectedHash.charCodeAt(index);
  }
  return difference === 0;
}
