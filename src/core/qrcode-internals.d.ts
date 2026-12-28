// Part of the `qrcode` package that its published types leave out.
declare module 'qrcode/lib/core/error-correction-code.js' {
  const tables: {
    getBlocksCount(version: number, level: { bit: number }): number
    getTotalCodewordsCount(version: number, level: { bit: number }): number
  }
  export default tables
}
