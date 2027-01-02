// Whether the signature of a commit is the one that GitHub itself makes, for a commit in the browser. It is checked against GitHub's public key, so nobody
// else can write a word into it. Any other signature could hold the mail address of its key, and nobody looks for that in it: such a gift waits.
import crypto from 'node:crypto';

/**
 * GitHub's public key, from https://github.com/web-flow.gpg, where anybody can compare it: 4096 bits of RSA, and its fingerprint is
 * 968479A1AFF927E37D1A566BB5690EEEBB952194. `made` is the time when it was made, since that belongs to the fingerprint. If GitHub takes a new one,
 * each gift from the browser waits until it stands here.
 */
export const GITHUB_KEY = {
  id: 'b5690eeebb952194',
  made: 1705428342,
  e: 'AQAB',
  n: [
    'sjfuL4hUDOkEKCq9ANltKxnTKG0ycDmbKNkD6XsG8gbLi96zVuTph61sFwITyjalCMjs3avDKEsaE07qi5LKGoYsRC_19p8oTgcU',
    'fRpGM_6CPUd52HC0WhUKEiaFXzretaKZC1M21gHoaW4E_BCpZ_CbBDatPtJw5VkItIdkPaBpqpYFc7JMJlWfC3sr-DIO4TerMMme',
    '5qGX5JKQ-flO2dl1bqws5Ekn4OM29pTESyaLNnggHO-PRArF9LezgX7RfmKoIyF4sV7Jtka1Kr1OOzpDrWXgIbwGHp2wt6a_RYWu',
    'TcaAVBGvtdTCvVujnEYcL8VQlKzFEehU0mcgv_1aV007a0ZTqqVOcBjGz986Z_YHqjlwpfKxe_tYADxv6PkBUEwbFRK7sIuCVqII',
    'kLkMjsACJRXv-3b2sVmRqb_8ltvi94Li-8WhyhVRrGsoZYrUEOV2vj9YkoCklw8kXgm1qLX6gHpqT8kiNuSx4d0nFyOjYHR0q0gW',
    'haI8AH4MWz0xEOmnSLChwkKH65y6zWt1DnhgxojjitGmFd44hAxgKLmrZDX9qvORKLI9X_ZWgqgB92CyQ-3XEp3tYgoSuakUwcjL',
    'yMnkg9DWzZ1TBThqV8kslrSm9pXabvAFgUCbCbPRZmAXFgBgQNqafiMWgp-qwSByLFFRUTfDlWSrBLAZFss',
  ].join(''),
};

const BEGIN = '-----BEGIN PGP SIGNATURE-----', END = '-----END PGP SIGNATURE-----', LONG = 543;

/** The checksum below the letters. */
function crc24(bytes) {
  let crc = 0xb704ce;
  for (const byte of bytes) { crc ^= byte << 16; for (let i = 0; i < 8; i++) { crc <<= 1; if (crc & 0x1000000) crc ^= 0x1864cfb; } }
  return Buffer.from([(crc >> 16) & 255, (crc >> 8) & 255, crc & 255]).toString('base64');
}

/** These bytes as GitHub writes them into the header of a commit, to the last line end. */
export const inHeader = (bytes) => `gpgsig ${[BEGIN, '', ...bytes.toString('base64').match(/.{1,64}/g), `=${crc24(bytes)}`, END, ''].join('\n ')}\n`;

/** All of GitHub's signature in front of its numbers. Free in it are only `time` and `two`, the first two bytes of what was signed. */
export const inFront = (key, time, two) => Buffer.concat([Buffer.from('c2c15c0400010800100502', 'hex'), time, Buffer.from(`0910${key.id}0000`, 'hex'), two, Buffer.from('1000', 'hex')]);

/** What GitHub signs: the commit without its signature, and the part of the signature that says when and with which key. */
export const signedWords = (commit, front) => Buffer.concat([commit, front.subarray(3, 25), Buffer.from([4, 255, 0, 0, 0, 22])]);

/**
 * Of the raw bytes of a commit: undefined if it has no signature, 'github' if its only one is genuine, and else 'other'. All of it is built anew out of its
 * bytes and has to be the same, so nothing can stand in front of it, behind it or between its lines.
 */
export function signatureOf(raw, key = GITHUB_KEY) {
  const all = raw.toString('latin1'), head = all.slice(0, all.indexOf('\n\n') + 1 || all.length), lines = head.split('\n'), at = lines.findIndex((line) => /^gpgsig/i.test(line));
  if (at < 0) return undefined;
  if (lines.filter((line) => /^gpgsig/i.test(line)).length > 1) return 'other';
  let end = at + 1;
  while (lines[end]?.startsWith(' ')) end++;
  const block = `${lines.slice(at, end).join('\n')}\n`, bytes = Buffer.from(lines.slice(at + 2, end).filter((line) => /^ [A-Za-z0-9+/]+={0,2}$/.test(line)).map((line) => line.slice(1)).join(''), 'base64');
  if (bytes.length !== LONG || inHeader(bytes) !== block) return 'other';
  const from = lines.slice(0, at).join('\n').length + (at ? 1 : 0), rest = Buffer.concat([raw.subarray(0, from), raw.subarray(from + block.length)]);
  const front = bytes.subarray(0, 31), words = signedWords(rest, front), two = crypto.createHash('sha256').update(words).digest().subarray(0, 2);
  if (!front.equals(inFront(key, bytes.subarray(11, 15), two))) return 'other';
  const known = crypto.createPublicKey({ key: { kty: 'RSA', n: key.n, e: key.e }, format: 'jwk' });
  return crypto.verify('sha256', words, { key: known, padding: crypto.constants.RSA_PKCS1_PADDING }, bytes.subarray(31)) ? 'github' : 'other';
}
