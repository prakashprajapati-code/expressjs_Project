/**
 * MsgPackSerializer
 *
 * Optional binary serializer using the msgpack format.
 * Faster and more compact than JSON for large or deeply-nested objects.
 *
 * Implements the ISerializer interface:
 *   serialize(value: any): Buffer | string
 *   deserialize(raw: Buffer | string): any
 *
 * HOW TO ENABLE:
 *   1. Install:  npm install @msgpack/msgpack
 *   2. Inject:   new ObjectCache({ serializer: new MsgPackSerializer() })
 *
 * This file stubs the interface so the architecture compiles without the
 * optional dependency. The error message tells users exactly what to install.
 */
class MsgPackSerializer {
  constructor() {
    // Attempt to load at construction time so the error is immediate and clear.
    try {
      this._msgpack = require("@msgpack/msgpack");
    } catch {
      throw new Error(
        "MsgPackSerializer requires the '@msgpack/msgpack' package.\n" +
          "Install it with:  npm install @msgpack/msgpack\n" +
          "Or use the default JsonSerializer (no install needed)."
      );
    }
  }

  /**
   * Serialize a value to a msgpack-encoded Uint8Array.
   *
   * @param {*} value
   * @returns {Uint8Array}
   */
  serialize(value) {
    return this._msgpack.encode(value);
  }

  /**
   * Deserialize a msgpack-encoded Uint8Array back to its original value.
   *
   * @param {Uint8Array} raw
   * @returns {*}
   */
  deserialize(raw) {
    return this._msgpack.decode(raw);
  }
}

module.exports = MsgPackSerializer;
