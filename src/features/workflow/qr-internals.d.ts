/**
 * The matrix builder that react-native-qrcode-svg draws from. QrCard imports it only to learn how many modules (the
 * little squares) one side of a code has, so that it can give the code a quiet zone of exactly four of them. The package is
 * pinned to an exact version in package.json. The import is static, so if the file ever disappears the bundle fails to
 * build (QrCard's fallback to a fixed quiet zone only covers a value that cannot be encoded); the kit's QrCard tests load
 * it (through QrCard), so an upgrade that moves it fails them first.
 */
declare module 'react-native-qrcode-svg/src/genMatrix' {
  /** One row per line of the code; a cell is 1 (dark) or 0 (light). */
  export default function genMatrix(value: string, errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H'): ArrayLike<number>[];
}
