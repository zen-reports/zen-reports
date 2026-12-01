const MAX_WORD = Math.pow(2, 32);

// Precomputed SHA-256 round and initial hash constants
const SHA256_K: number[] = [];
const SHA256_H_INIT: number[] = [];

(function initSha256Constants() {
  const isComposite: Record<number, boolean> = {};
  let primeCounter = 0;
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = true;
      }
      if (primeCounter < 8) {
        SHA256_H_INIT[primeCounter] = (Math.pow(candidate, 1 / 2) * MAX_WORD) | 0;
      }
      SHA256_K[primeCounter] = (Math.pow(candidate, 1 / 3) * MAX_WORD) | 0;
      primeCounter++;
    }
  }
})();

/**
 * Performs a 32-bit right rotation on a numeric value.
 *
 * @param value - 32-bit integer value.
 * @param amount - Bit offset to rotate right by.
 * @returns Rotated 32-bit integer.
 */
function rightRotate(value: number, amount: number): number {
  return (value >>> amount) | (value << (32 - amount));
}

/**
 * Pure JavaScript synchronous SHA-256 hash generator for string inputs.
 *
 * @param str - Input string to compute hash for.
 * @returns 64-character hexadecimal SHA-256 hash string.
 */
export function sha256Sync(str: string): string {
  const hash = SHA256_H_INIT.slice(0);
  const k = SHA256_K;

  let wordsStr = str + '\x80';
  while (wordsStr.length % 64 !== 56) wordsStr += '\x00';

  const words: number[] = [];
  const asciiBitLength = str.length * 8;

  for (let i = 0; i < wordsStr.length; i++) {
    const charCode = wordsStr.charCodeAt(i);
    words[i >> 2] |= charCode << (((3 - i) % 4) * 8);
  }

  words[words.length] = (asciiBitLength / MAX_WORD) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length;) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);

    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15],
        w2 = w[i - 2];
      const a = hash[0],
        e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

      hash[7] = hash[6];
      hash[6] = hash[5];
      hash[5] = hash[4];
      hash[4] = (hash[3] + temp1) | 0;
      hash[3] = hash[2];
      hash[2] = hash[1];
      hash[1] = hash[0];
      hash[0] = (temp1 + temp2) | 0;
    }

    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  let result = '';
  for (let i = 0; i < 8; i++) {
    for (let j = 3; j >= 0; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }

  return result;
}
