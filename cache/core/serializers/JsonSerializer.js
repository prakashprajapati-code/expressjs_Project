/**
 * JsonSerializer
 *
 * Default serializer for the cache module.
 * Converts any JS value to a JSON string for storage,
 * and parses it back on retrieval.
 *
 * Implements the ISerializer interface:
 *   serialize(value: any): string
 *   deserialize(raw: string): any
 *
 * To swap serializers, implement the same two methods and inject via options:
 *   new ObjectCache({ serializer: new MsgPackSerializer() })
 */
class JsonSerializer {
  /**
   * Serialize a value to a JSON string.
   *
   * @param {*} value - Any serializable JS value
   * @returns {string} - JSON string
   * @throws {Error}   - If value contains circular references or functions
   */
  serialize(value) {
    try {
      return JSON.stringify(value);
    } catch (err) {
      throw new Error(
        `JsonSerializer.serialize failed: ${err.message}. ` +
          "Ensure the value contains no circular references or functions."
      );
    }
  }

  /**
   * Deserialize a JSON string back to its original value.
   *
   * @param {string} raw - JSON string from storage
   * @returns {*}        - Parsed JS value
   * @throws {Error}     - If raw is not valid JSON
   */
  deserialize(raw) {
    try {
      return JSON.parse(raw);
    } catch (err) {
      throw new Error(
        `JsonSerializer.deserialize failed: ${err.message}. ` +
          "The stored value may be corrupted or was not serialized with JsonSerializer."
      );
    }
  }
}

module.exports = JsonSerializer;
