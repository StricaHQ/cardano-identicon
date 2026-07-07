// TextEncoder is a global in both Node.js (>=11) and browsers, but it isn't
// in the ES lib typings. Declare it minimally instead of pulling in lib.dom.
declare class TextEncoder {
  encode(input: string): Uint8Array;
}
