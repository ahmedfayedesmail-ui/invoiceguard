var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/base64-js/index.js
var require_base64_js = __commonJS({
  "node_modules/base64-js/index.js"(exports) {
    "use strict";
    init_buffer_shim();
    exports.byteLength = byteLength;
    exports.toByteArray = toByteArray;
    exports.fromByteArray = fromByteArray;
    var lookup = [];
    var revLookup = [];
    var Arr = typeof Uint8Array !== "undefined" ? Uint8Array : Array;
    var code = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for (i = 0, len = code.length; i < len; ++i) {
      lookup[i] = code[i];
      revLookup[code.charCodeAt(i)] = i;
    }
    var i;
    var len;
    revLookup["-".charCodeAt(0)] = 62;
    revLookup["_".charCodeAt(0)] = 63;
    function getLens(b64) {
      var len2 = b64.length;
      if (len2 % 4 > 0) {
        throw new Error("Invalid string. Length must be a multiple of 4");
      }
      var validLen = b64.indexOf("=");
      if (validLen === -1) validLen = len2;
      var placeHoldersLen = validLen === len2 ? 0 : 4 - validLen % 4;
      return [validLen, placeHoldersLen];
    }
    function byteLength(b64) {
      var lens = getLens(b64);
      var validLen = lens[0];
      var placeHoldersLen = lens[1];
      return (validLen + placeHoldersLen) * 3 / 4 - placeHoldersLen;
    }
    function _byteLength(b64, validLen, placeHoldersLen) {
      return (validLen + placeHoldersLen) * 3 / 4 - placeHoldersLen;
    }
    function toByteArray(b64) {
      var tmp;
      var lens = getLens(b64);
      var validLen = lens[0];
      var placeHoldersLen = lens[1];
      var arr = new Arr(_byteLength(b64, validLen, placeHoldersLen));
      var curByte = 0;
      var len2 = placeHoldersLen > 0 ? validLen - 4 : validLen;
      var i2;
      for (i2 = 0; i2 < len2; i2 += 4) {
        tmp = revLookup[b64.charCodeAt(i2)] << 18 | revLookup[b64.charCodeAt(i2 + 1)] << 12 | revLookup[b64.charCodeAt(i2 + 2)] << 6 | revLookup[b64.charCodeAt(i2 + 3)];
        arr[curByte++] = tmp >> 16 & 255;
        arr[curByte++] = tmp >> 8 & 255;
        arr[curByte++] = tmp & 255;
      }
      if (placeHoldersLen === 2) {
        tmp = revLookup[b64.charCodeAt(i2)] << 2 | revLookup[b64.charCodeAt(i2 + 1)] >> 4;
        arr[curByte++] = tmp & 255;
      }
      if (placeHoldersLen === 1) {
        tmp = revLookup[b64.charCodeAt(i2)] << 10 | revLookup[b64.charCodeAt(i2 + 1)] << 4 | revLookup[b64.charCodeAt(i2 + 2)] >> 2;
        arr[curByte++] = tmp >> 8 & 255;
        arr[curByte++] = tmp & 255;
      }
      return arr;
    }
    function tripletToBase64(num) {
      return lookup[num >> 18 & 63] + lookup[num >> 12 & 63] + lookup[num >> 6 & 63] + lookup[num & 63];
    }
    function encodeChunk(uint8, start, end) {
      var tmp;
      var output = [];
      for (var i2 = start; i2 < end; i2 += 3) {
        tmp = (uint8[i2] << 16 & 16711680) + (uint8[i2 + 1] << 8 & 65280) + (uint8[i2 + 2] & 255);
        output.push(tripletToBase64(tmp));
      }
      return output.join("");
    }
    function fromByteArray(uint8) {
      var tmp;
      var len2 = uint8.length;
      var extraBytes = len2 % 3;
      var parts = [];
      var maxChunkLength = 16383;
      for (var i2 = 0, len22 = len2 - extraBytes; i2 < len22; i2 += maxChunkLength) {
        parts.push(encodeChunk(uint8, i2, i2 + maxChunkLength > len22 ? len22 : i2 + maxChunkLength));
      }
      if (extraBytes === 1) {
        tmp = uint8[len2 - 1];
        parts.push(
          lookup[tmp >> 2] + lookup[tmp << 4 & 63] + "=="
        );
      } else if (extraBytes === 2) {
        tmp = (uint8[len2 - 2] << 8) + uint8[len2 - 1];
        parts.push(
          lookup[tmp >> 10] + lookup[tmp >> 4 & 63] + lookup[tmp << 2 & 63] + "="
        );
      }
      return parts.join("");
    }
  }
});

// node_modules/ieee754/index.js
var require_ieee754 = __commonJS({
  "node_modules/ieee754/index.js"(exports) {
    init_buffer_shim();
    exports.read = function(buffer, offset, isLE, mLen, nBytes) {
      var e, m;
      var eLen = nBytes * 8 - mLen - 1;
      var eMax = (1 << eLen) - 1;
      var eBias = eMax >> 1;
      var nBits = -7;
      var i = isLE ? nBytes - 1 : 0;
      var d = isLE ? -1 : 1;
      var s = buffer[offset + i];
      i += d;
      e = s & (1 << -nBits) - 1;
      s >>= -nBits;
      nBits += eLen;
      for (; nBits > 0; e = e * 256 + buffer[offset + i], i += d, nBits -= 8) {
      }
      m = e & (1 << -nBits) - 1;
      e >>= -nBits;
      nBits += mLen;
      for (; nBits > 0; m = m * 256 + buffer[offset + i], i += d, nBits -= 8) {
      }
      if (e === 0) {
        e = 1 - eBias;
      } else if (e === eMax) {
        return m ? NaN : (s ? -1 : 1) * Infinity;
      } else {
        m = m + Math.pow(2, mLen);
        e = e - eBias;
      }
      return (s ? -1 : 1) * m * Math.pow(2, e - mLen);
    };
    exports.write = function(buffer, value, offset, isLE, mLen, nBytes) {
      var e, m, c;
      var eLen = nBytes * 8 - mLen - 1;
      var eMax = (1 << eLen) - 1;
      var eBias = eMax >> 1;
      var rt = mLen === 23 ? Math.pow(2, -24) - Math.pow(2, -77) : 0;
      var i = isLE ? 0 : nBytes - 1;
      var d = isLE ? 1 : -1;
      var s = value < 0 || value === 0 && 1 / value < 0 ? 1 : 0;
      value = Math.abs(value);
      if (isNaN(value) || value === Infinity) {
        m = isNaN(value) ? 1 : 0;
        e = eMax;
      } else {
        e = Math.floor(Math.log(value) / Math.LN2);
        if (value * (c = Math.pow(2, -e)) < 1) {
          e--;
          c *= 2;
        }
        if (e + eBias >= 1) {
          value += rt / c;
        } else {
          value += rt * Math.pow(2, 1 - eBias);
        }
        if (value * c >= 2) {
          e++;
          c /= 2;
        }
        if (e + eBias >= eMax) {
          m = 0;
          e = eMax;
        } else if (e + eBias >= 1) {
          m = (value * c - 1) * Math.pow(2, mLen);
          e = e + eBias;
        } else {
          m = value * Math.pow(2, eBias - 1) * Math.pow(2, mLen);
          e = 0;
        }
      }
      for (; mLen >= 8; buffer[offset + i] = m & 255, i += d, m /= 256, mLen -= 8) {
      }
      e = e << mLen | m;
      eLen += mLen;
      for (; eLen > 0; buffer[offset + i] = e & 255, i += d, e /= 256, eLen -= 8) {
      }
      buffer[offset + i - d] |= s * 128;
    };
  }
});

// node_modules/buffer/index.js
var require_buffer = __commonJS({
  "node_modules/buffer/index.js"(exports) {
    "use strict";
    init_buffer_shim();
    var base64 = require_base64_js();
    var ieee754 = require_ieee754();
    var customInspectSymbol = typeof Symbol === "function" && typeof Symbol["for"] === "function" ? Symbol["for"]("nodejs.util.inspect.custom") : null;
    exports.Buffer = Buffer3;
    exports.SlowBuffer = SlowBuffer;
    exports.INSPECT_MAX_BYTES = 50;
    var K_MAX_LENGTH = 2147483647;
    exports.kMaxLength = K_MAX_LENGTH;
    Buffer3.TYPED_ARRAY_SUPPORT = typedArraySupport();
    if (!Buffer3.TYPED_ARRAY_SUPPORT && typeof console !== "undefined" && typeof console.error === "function") {
      console.error(
        "This browser lacks typed array (Uint8Array) support which is required by `buffer` v5.x. Use `buffer` v4.x if you require old browser support."
      );
    }
    function typedArraySupport() {
      try {
        const arr = new Uint8Array(1);
        const proto = { foo: function() {
          return 42;
        } };
        Object.setPrototypeOf(proto, Uint8Array.prototype);
        Object.setPrototypeOf(arr, proto);
        return arr.foo() === 42;
      } catch (e) {
        return false;
      }
    }
    Object.defineProperty(Buffer3.prototype, "parent", {
      enumerable: true,
      get: function() {
        if (!Buffer3.isBuffer(this)) return void 0;
        return this.buffer;
      }
    });
    Object.defineProperty(Buffer3.prototype, "offset", {
      enumerable: true,
      get: function() {
        if (!Buffer3.isBuffer(this)) return void 0;
        return this.byteOffset;
      }
    });
    function createBuffer(length) {
      if (length > K_MAX_LENGTH) {
        throw new RangeError('The value "' + length + '" is invalid for option "size"');
      }
      const buf = new Uint8Array(length);
      Object.setPrototypeOf(buf, Buffer3.prototype);
      return buf;
    }
    function Buffer3(arg, encodingOrOffset, length) {
      if (typeof arg === "number") {
        if (typeof encodingOrOffset === "string") {
          throw new TypeError(
            'The "string" argument must be of type string. Received type number'
          );
        }
        return allocUnsafe(arg);
      }
      return from(arg, encodingOrOffset, length);
    }
    Buffer3.poolSize = 8192;
    function from(value, encodingOrOffset, length) {
      if (typeof value === "string") {
        return fromString(value, encodingOrOffset);
      }
      if (ArrayBuffer.isView(value)) {
        return fromArrayView(value);
      }
      if (value == null) {
        throw new TypeError(
          "The first argument must be one of type string, Buffer, ArrayBuffer, Array, or Array-like Object. Received type " + typeof value
        );
      }
      if (isInstance(value, ArrayBuffer) || value && isInstance(value.buffer, ArrayBuffer)) {
        return fromArrayBuffer(value, encodingOrOffset, length);
      }
      if (typeof SharedArrayBuffer !== "undefined" && (isInstance(value, SharedArrayBuffer) || value && isInstance(value.buffer, SharedArrayBuffer))) {
        return fromArrayBuffer(value, encodingOrOffset, length);
      }
      if (typeof value === "number") {
        throw new TypeError(
          'The "value" argument must not be of type number. Received type number'
        );
      }
      const valueOf = value.valueOf && value.valueOf();
      if (valueOf != null && valueOf !== value) {
        return Buffer3.from(valueOf, encodingOrOffset, length);
      }
      const b = fromObject(value);
      if (b) return b;
      if (typeof Symbol !== "undefined" && Symbol.toPrimitive != null && typeof value[Symbol.toPrimitive] === "function") {
        return Buffer3.from(value[Symbol.toPrimitive]("string"), encodingOrOffset, length);
      }
      throw new TypeError(
        "The first argument must be one of type string, Buffer, ArrayBuffer, Array, or Array-like Object. Received type " + typeof value
      );
    }
    Buffer3.from = function(value, encodingOrOffset, length) {
      return from(value, encodingOrOffset, length);
    };
    Object.setPrototypeOf(Buffer3.prototype, Uint8Array.prototype);
    Object.setPrototypeOf(Buffer3, Uint8Array);
    function assertSize(size) {
      if (typeof size !== "number") {
        throw new TypeError('"size" argument must be of type number');
      } else if (size < 0) {
        throw new RangeError('The value "' + size + '" is invalid for option "size"');
      }
    }
    function alloc(size, fill, encoding) {
      assertSize(size);
      if (size <= 0) {
        return createBuffer(size);
      }
      if (fill !== void 0) {
        return typeof encoding === "string" ? createBuffer(size).fill(fill, encoding) : createBuffer(size).fill(fill);
      }
      return createBuffer(size);
    }
    Buffer3.alloc = function(size, fill, encoding) {
      return alloc(size, fill, encoding);
    };
    function allocUnsafe(size) {
      assertSize(size);
      return createBuffer(size < 0 ? 0 : checked(size) | 0);
    }
    Buffer3.allocUnsafe = function(size) {
      return allocUnsafe(size);
    };
    Buffer3.allocUnsafeSlow = function(size) {
      return allocUnsafe(size);
    };
    function fromString(string, encoding) {
      if (typeof encoding !== "string" || encoding === "") {
        encoding = "utf8";
      }
      if (!Buffer3.isEncoding(encoding)) {
        throw new TypeError("Unknown encoding: " + encoding);
      }
      const length = byteLength(string, encoding) | 0;
      let buf = createBuffer(length);
      const actual = buf.write(string, encoding);
      if (actual !== length) {
        buf = buf.slice(0, actual);
      }
      return buf;
    }
    function fromArrayLike(array) {
      const length = array.length < 0 ? 0 : checked(array.length) | 0;
      const buf = createBuffer(length);
      for (let i = 0; i < length; i += 1) {
        buf[i] = array[i] & 255;
      }
      return buf;
    }
    function fromArrayView(arrayView) {
      if (isInstance(arrayView, Uint8Array)) {
        const copy = new Uint8Array(arrayView);
        return fromArrayBuffer(copy.buffer, copy.byteOffset, copy.byteLength);
      }
      return fromArrayLike(arrayView);
    }
    function fromArrayBuffer(array, byteOffset, length) {
      if (byteOffset < 0 || array.byteLength < byteOffset) {
        throw new RangeError('"offset" is outside of buffer bounds');
      }
      if (array.byteLength < byteOffset + (length || 0)) {
        throw new RangeError('"length" is outside of buffer bounds');
      }
      let buf;
      if (byteOffset === void 0 && length === void 0) {
        buf = new Uint8Array(array);
      } else if (length === void 0) {
        buf = new Uint8Array(array, byteOffset);
      } else {
        buf = new Uint8Array(array, byteOffset, length);
      }
      Object.setPrototypeOf(buf, Buffer3.prototype);
      return buf;
    }
    function fromObject(obj) {
      if (Buffer3.isBuffer(obj)) {
        const len = checked(obj.length) | 0;
        const buf = createBuffer(len);
        if (buf.length === 0) {
          return buf;
        }
        obj.copy(buf, 0, 0, len);
        return buf;
      }
      if (obj.length !== void 0) {
        if (typeof obj.length !== "number" || numberIsNaN(obj.length)) {
          return createBuffer(0);
        }
        return fromArrayLike(obj);
      }
      if (obj.type === "Buffer" && Array.isArray(obj.data)) {
        return fromArrayLike(obj.data);
      }
    }
    function checked(length) {
      if (length >= K_MAX_LENGTH) {
        throw new RangeError("Attempt to allocate Buffer larger than maximum size: 0x" + K_MAX_LENGTH.toString(16) + " bytes");
      }
      return length | 0;
    }
    function SlowBuffer(length) {
      if (+length != length) {
        length = 0;
      }
      return Buffer3.alloc(+length);
    }
    Buffer3.isBuffer = function isBuffer(b) {
      return b != null && b._isBuffer === true && b !== Buffer3.prototype;
    };
    Buffer3.compare = function compare(a, b) {
      if (isInstance(a, Uint8Array)) a = Buffer3.from(a, a.offset, a.byteLength);
      if (isInstance(b, Uint8Array)) b = Buffer3.from(b, b.offset, b.byteLength);
      if (!Buffer3.isBuffer(a) || !Buffer3.isBuffer(b)) {
        throw new TypeError(
          'The "buf1", "buf2" arguments must be one of type Buffer or Uint8Array'
        );
      }
      if (a === b) return 0;
      let x = a.length;
      let y = b.length;
      for (let i = 0, len = Math.min(x, y); i < len; ++i) {
        if (a[i] !== b[i]) {
          x = a[i];
          y = b[i];
          break;
        }
      }
      if (x < y) return -1;
      if (y < x) return 1;
      return 0;
    };
    Buffer3.isEncoding = function isEncoding(encoding) {
      switch (String(encoding).toLowerCase()) {
        case "hex":
        case "utf8":
        case "utf-8":
        case "ascii":
        case "latin1":
        case "binary":
        case "base64":
        case "ucs2":
        case "ucs-2":
        case "utf16le":
        case "utf-16le":
          return true;
        default:
          return false;
      }
    };
    Buffer3.concat = function concat(list, length) {
      if (!Array.isArray(list)) {
        throw new TypeError('"list" argument must be an Array of Buffers');
      }
      if (list.length === 0) {
        return Buffer3.alloc(0);
      }
      let i;
      if (length === void 0) {
        length = 0;
        for (i = 0; i < list.length; ++i) {
          length += list[i].length;
        }
      }
      const buffer = Buffer3.allocUnsafe(length);
      let pos = 0;
      for (i = 0; i < list.length; ++i) {
        let buf = list[i];
        if (isInstance(buf, Uint8Array)) {
          if (pos + buf.length > buffer.length) {
            if (!Buffer3.isBuffer(buf)) buf = Buffer3.from(buf);
            buf.copy(buffer, pos);
          } else {
            Uint8Array.prototype.set.call(
              buffer,
              buf,
              pos
            );
          }
        } else if (!Buffer3.isBuffer(buf)) {
          throw new TypeError('"list" argument must be an Array of Buffers');
        } else {
          buf.copy(buffer, pos);
        }
        pos += buf.length;
      }
      return buffer;
    };
    function byteLength(string, encoding) {
      if (Buffer3.isBuffer(string)) {
        return string.length;
      }
      if (ArrayBuffer.isView(string) || isInstance(string, ArrayBuffer)) {
        return string.byteLength;
      }
      if (typeof string !== "string") {
        throw new TypeError(
          'The "string" argument must be one of type string, Buffer, or ArrayBuffer. Received type ' + typeof string
        );
      }
      const len = string.length;
      const mustMatch = arguments.length > 2 && arguments[2] === true;
      if (!mustMatch && len === 0) return 0;
      let loweredCase = false;
      for (; ; ) {
        switch (encoding) {
          case "ascii":
          case "latin1":
          case "binary":
            return len;
          case "utf8":
          case "utf-8":
            return utf8ToBytes(string).length;
          case "ucs2":
          case "ucs-2":
          case "utf16le":
          case "utf-16le":
            return len * 2;
          case "hex":
            return len >>> 1;
          case "base64":
            return base64ToBytes(string).length;
          default:
            if (loweredCase) {
              return mustMatch ? -1 : utf8ToBytes(string).length;
            }
            encoding = ("" + encoding).toLowerCase();
            loweredCase = true;
        }
      }
    }
    Buffer3.byteLength = byteLength;
    function slowToString(encoding, start, end) {
      let loweredCase = false;
      if (start === void 0 || start < 0) {
        start = 0;
      }
      if (start > this.length) {
        return "";
      }
      if (end === void 0 || end > this.length) {
        end = this.length;
      }
      if (end <= 0) {
        return "";
      }
      end >>>= 0;
      start >>>= 0;
      if (end <= start) {
        return "";
      }
      if (!encoding) encoding = "utf8";
      while (true) {
        switch (encoding) {
          case "hex":
            return hexSlice(this, start, end);
          case "utf8":
          case "utf-8":
            return utf8Slice(this, start, end);
          case "ascii":
            return asciiSlice(this, start, end);
          case "latin1":
          case "binary":
            return latin1Slice(this, start, end);
          case "base64":
            return base64Slice(this, start, end);
          case "ucs2":
          case "ucs-2":
          case "utf16le":
          case "utf-16le":
            return utf16leSlice(this, start, end);
          default:
            if (loweredCase) throw new TypeError("Unknown encoding: " + encoding);
            encoding = (encoding + "").toLowerCase();
            loweredCase = true;
        }
      }
    }
    Buffer3.prototype._isBuffer = true;
    function swap(b, n, m) {
      const i = b[n];
      b[n] = b[m];
      b[m] = i;
    }
    Buffer3.prototype.swap16 = function swap16() {
      const len = this.length;
      if (len % 2 !== 0) {
        throw new RangeError("Buffer size must be a multiple of 16-bits");
      }
      for (let i = 0; i < len; i += 2) {
        swap(this, i, i + 1);
      }
      return this;
    };
    Buffer3.prototype.swap32 = function swap32() {
      const len = this.length;
      if (len % 4 !== 0) {
        throw new RangeError("Buffer size must be a multiple of 32-bits");
      }
      for (let i = 0; i < len; i += 4) {
        swap(this, i, i + 3);
        swap(this, i + 1, i + 2);
      }
      return this;
    };
    Buffer3.prototype.swap64 = function swap64() {
      const len = this.length;
      if (len % 8 !== 0) {
        throw new RangeError("Buffer size must be a multiple of 64-bits");
      }
      for (let i = 0; i < len; i += 8) {
        swap(this, i, i + 7);
        swap(this, i + 1, i + 6);
        swap(this, i + 2, i + 5);
        swap(this, i + 3, i + 4);
      }
      return this;
    };
    Buffer3.prototype.toString = function toString() {
      const length = this.length;
      if (length === 0) return "";
      if (arguments.length === 0) return utf8Slice(this, 0, length);
      return slowToString.apply(this, arguments);
    };
    Buffer3.prototype.toLocaleString = Buffer3.prototype.toString;
    Buffer3.prototype.equals = function equals(b) {
      if (!Buffer3.isBuffer(b)) throw new TypeError("Argument must be a Buffer");
      if (this === b) return true;
      return Buffer3.compare(this, b) === 0;
    };
    Buffer3.prototype.inspect = function inspect() {
      let str = "";
      const max = exports.INSPECT_MAX_BYTES;
      str = this.toString("hex", 0, max).replace(/(.{2})/g, "$1 ").trim();
      if (this.length > max) str += " ... ";
      return "<Buffer " + str + ">";
    };
    if (customInspectSymbol) {
      Buffer3.prototype[customInspectSymbol] = Buffer3.prototype.inspect;
    }
    Buffer3.prototype.compare = function compare(target, start, end, thisStart, thisEnd) {
      if (isInstance(target, Uint8Array)) {
        target = Buffer3.from(target, target.offset, target.byteLength);
      }
      if (!Buffer3.isBuffer(target)) {
        throw new TypeError(
          'The "target" argument must be one of type Buffer or Uint8Array. Received type ' + typeof target
        );
      }
      if (start === void 0) {
        start = 0;
      }
      if (end === void 0) {
        end = target ? target.length : 0;
      }
      if (thisStart === void 0) {
        thisStart = 0;
      }
      if (thisEnd === void 0) {
        thisEnd = this.length;
      }
      if (start < 0 || end > target.length || thisStart < 0 || thisEnd > this.length) {
        throw new RangeError("out of range index");
      }
      if (thisStart >= thisEnd && start >= end) {
        return 0;
      }
      if (thisStart >= thisEnd) {
        return -1;
      }
      if (start >= end) {
        return 1;
      }
      start >>>= 0;
      end >>>= 0;
      thisStart >>>= 0;
      thisEnd >>>= 0;
      if (this === target) return 0;
      let x = thisEnd - thisStart;
      let y = end - start;
      const len = Math.min(x, y);
      const thisCopy = this.slice(thisStart, thisEnd);
      const targetCopy = target.slice(start, end);
      for (let i = 0; i < len; ++i) {
        if (thisCopy[i] !== targetCopy[i]) {
          x = thisCopy[i];
          y = targetCopy[i];
          break;
        }
      }
      if (x < y) return -1;
      if (y < x) return 1;
      return 0;
    };
    function bidirectionalIndexOf(buffer, val, byteOffset, encoding, dir) {
      if (buffer.length === 0) return -1;
      if (typeof byteOffset === "string") {
        encoding = byteOffset;
        byteOffset = 0;
      } else if (byteOffset > 2147483647) {
        byteOffset = 2147483647;
      } else if (byteOffset < -2147483648) {
        byteOffset = -2147483648;
      }
      byteOffset = +byteOffset;
      if (numberIsNaN(byteOffset)) {
        byteOffset = dir ? 0 : buffer.length - 1;
      }
      if (byteOffset < 0) byteOffset = buffer.length + byteOffset;
      if (byteOffset >= buffer.length) {
        if (dir) return -1;
        else byteOffset = buffer.length - 1;
      } else if (byteOffset < 0) {
        if (dir) byteOffset = 0;
        else return -1;
      }
      if (typeof val === "string") {
        val = Buffer3.from(val, encoding);
      }
      if (Buffer3.isBuffer(val)) {
        if (val.length === 0) {
          return -1;
        }
        return arrayIndexOf(buffer, val, byteOffset, encoding, dir);
      } else if (typeof val === "number") {
        val = val & 255;
        if (typeof Uint8Array.prototype.indexOf === "function") {
          if (dir) {
            return Uint8Array.prototype.indexOf.call(buffer, val, byteOffset);
          } else {
            return Uint8Array.prototype.lastIndexOf.call(buffer, val, byteOffset);
          }
        }
        return arrayIndexOf(buffer, [val], byteOffset, encoding, dir);
      }
      throw new TypeError("val must be string, number or Buffer");
    }
    function arrayIndexOf(arr, val, byteOffset, encoding, dir) {
      let indexSize = 1;
      let arrLength = arr.length;
      let valLength = val.length;
      if (encoding !== void 0) {
        encoding = String(encoding).toLowerCase();
        if (encoding === "ucs2" || encoding === "ucs-2" || encoding === "utf16le" || encoding === "utf-16le") {
          if (arr.length < 2 || val.length < 2) {
            return -1;
          }
          indexSize = 2;
          arrLength /= 2;
          valLength /= 2;
          byteOffset /= 2;
        }
      }
      function read(buf, i2) {
        if (indexSize === 1) {
          return buf[i2];
        } else {
          return buf.readUInt16BE(i2 * indexSize);
        }
      }
      let i;
      if (dir) {
        let foundIndex = -1;
        for (i = byteOffset; i < arrLength; i++) {
          if (read(arr, i) === read(val, foundIndex === -1 ? 0 : i - foundIndex)) {
            if (foundIndex === -1) foundIndex = i;
            if (i - foundIndex + 1 === valLength) return foundIndex * indexSize;
          } else {
            if (foundIndex !== -1) i -= i - foundIndex;
            foundIndex = -1;
          }
        }
      } else {
        if (byteOffset + valLength > arrLength) byteOffset = arrLength - valLength;
        for (i = byteOffset; i >= 0; i--) {
          let found = true;
          for (let j = 0; j < valLength; j++) {
            if (read(arr, i + j) !== read(val, j)) {
              found = false;
              break;
            }
          }
          if (found) return i;
        }
      }
      return -1;
    }
    Buffer3.prototype.includes = function includes(val, byteOffset, encoding) {
      return this.indexOf(val, byteOffset, encoding) !== -1;
    };
    Buffer3.prototype.indexOf = function indexOf(val, byteOffset, encoding) {
      return bidirectionalIndexOf(this, val, byteOffset, encoding, true);
    };
    Buffer3.prototype.lastIndexOf = function lastIndexOf(val, byteOffset, encoding) {
      return bidirectionalIndexOf(this, val, byteOffset, encoding, false);
    };
    function hexWrite(buf, string, offset, length) {
      offset = Number(offset) || 0;
      const remaining = buf.length - offset;
      if (!length) {
        length = remaining;
      } else {
        length = Number(length);
        if (length > remaining) {
          length = remaining;
        }
      }
      const strLen = string.length;
      if (length > strLen / 2) {
        length = strLen / 2;
      }
      let i;
      for (i = 0; i < length; ++i) {
        const parsed = parseInt(string.substr(i * 2, 2), 16);
        if (numberIsNaN(parsed)) return i;
        buf[offset + i] = parsed;
      }
      return i;
    }
    function utf8Write(buf, string, offset, length) {
      return blitBuffer(utf8ToBytes(string, buf.length - offset), buf, offset, length);
    }
    function asciiWrite(buf, string, offset, length) {
      return blitBuffer(asciiToBytes(string), buf, offset, length);
    }
    function base64Write(buf, string, offset, length) {
      return blitBuffer(base64ToBytes(string), buf, offset, length);
    }
    function ucs2Write(buf, string, offset, length) {
      return blitBuffer(utf16leToBytes(string, buf.length - offset), buf, offset, length);
    }
    Buffer3.prototype.write = function write(string, offset, length, encoding) {
      if (offset === void 0) {
        encoding = "utf8";
        length = this.length;
        offset = 0;
      } else if (length === void 0 && typeof offset === "string") {
        encoding = offset;
        length = this.length;
        offset = 0;
      } else if (isFinite(offset)) {
        offset = offset >>> 0;
        if (isFinite(length)) {
          length = length >>> 0;
          if (encoding === void 0) encoding = "utf8";
        } else {
          encoding = length;
          length = void 0;
        }
      } else {
        throw new Error(
          "Buffer.write(string, encoding, offset[, length]) is no longer supported"
        );
      }
      const remaining = this.length - offset;
      if (length === void 0 || length > remaining) length = remaining;
      if (string.length > 0 && (length < 0 || offset < 0) || offset > this.length) {
        throw new RangeError("Attempt to write outside buffer bounds");
      }
      if (!encoding) encoding = "utf8";
      let loweredCase = false;
      for (; ; ) {
        switch (encoding) {
          case "hex":
            return hexWrite(this, string, offset, length);
          case "utf8":
          case "utf-8":
            return utf8Write(this, string, offset, length);
          case "ascii":
          case "latin1":
          case "binary":
            return asciiWrite(this, string, offset, length);
          case "base64":
            return base64Write(this, string, offset, length);
          case "ucs2":
          case "ucs-2":
          case "utf16le":
          case "utf-16le":
            return ucs2Write(this, string, offset, length);
          default:
            if (loweredCase) throw new TypeError("Unknown encoding: " + encoding);
            encoding = ("" + encoding).toLowerCase();
            loweredCase = true;
        }
      }
    };
    Buffer3.prototype.toJSON = function toJSON() {
      return {
        type: "Buffer",
        data: Array.prototype.slice.call(this._arr || this, 0)
      };
    };
    function base64Slice(buf, start, end) {
      if (start === 0 && end === buf.length) {
        return base64.fromByteArray(buf);
      } else {
        return base64.fromByteArray(buf.slice(start, end));
      }
    }
    function utf8Slice(buf, start, end) {
      end = Math.min(buf.length, end);
      const res = [];
      let i = start;
      while (i < end) {
        const firstByte = buf[i];
        let codePoint = null;
        let bytesPerSequence = firstByte > 239 ? 4 : firstByte > 223 ? 3 : firstByte > 191 ? 2 : 1;
        if (i + bytesPerSequence <= end) {
          let secondByte, thirdByte, fourthByte, tempCodePoint;
          switch (bytesPerSequence) {
            case 1:
              if (firstByte < 128) {
                codePoint = firstByte;
              }
              break;
            case 2:
              secondByte = buf[i + 1];
              if ((secondByte & 192) === 128) {
                tempCodePoint = (firstByte & 31) << 6 | secondByte & 63;
                if (tempCodePoint > 127) {
                  codePoint = tempCodePoint;
                }
              }
              break;
            case 3:
              secondByte = buf[i + 1];
              thirdByte = buf[i + 2];
              if ((secondByte & 192) === 128 && (thirdByte & 192) === 128) {
                tempCodePoint = (firstByte & 15) << 12 | (secondByte & 63) << 6 | thirdByte & 63;
                if (tempCodePoint > 2047 && (tempCodePoint < 55296 || tempCodePoint > 57343)) {
                  codePoint = tempCodePoint;
                }
              }
              break;
            case 4:
              secondByte = buf[i + 1];
              thirdByte = buf[i + 2];
              fourthByte = buf[i + 3];
              if ((secondByte & 192) === 128 && (thirdByte & 192) === 128 && (fourthByte & 192) === 128) {
                tempCodePoint = (firstByte & 15) << 18 | (secondByte & 63) << 12 | (thirdByte & 63) << 6 | fourthByte & 63;
                if (tempCodePoint > 65535 && tempCodePoint < 1114112) {
                  codePoint = tempCodePoint;
                }
              }
          }
        }
        if (codePoint === null) {
          codePoint = 65533;
          bytesPerSequence = 1;
        } else if (codePoint > 65535) {
          codePoint -= 65536;
          res.push(codePoint >>> 10 & 1023 | 55296);
          codePoint = 56320 | codePoint & 1023;
        }
        res.push(codePoint);
        i += bytesPerSequence;
      }
      return decodeCodePointsArray(res);
    }
    var MAX_ARGUMENTS_LENGTH = 4096;
    function decodeCodePointsArray(codePoints) {
      const len = codePoints.length;
      if (len <= MAX_ARGUMENTS_LENGTH) {
        return String.fromCharCode.apply(String, codePoints);
      }
      let res = "";
      let i = 0;
      while (i < len) {
        res += String.fromCharCode.apply(
          String,
          codePoints.slice(i, i += MAX_ARGUMENTS_LENGTH)
        );
      }
      return res;
    }
    function asciiSlice(buf, start, end) {
      let ret = "";
      end = Math.min(buf.length, end);
      for (let i = start; i < end; ++i) {
        ret += String.fromCharCode(buf[i] & 127);
      }
      return ret;
    }
    function latin1Slice(buf, start, end) {
      let ret = "";
      end = Math.min(buf.length, end);
      for (let i = start; i < end; ++i) {
        ret += String.fromCharCode(buf[i]);
      }
      return ret;
    }
    function hexSlice(buf, start, end) {
      const len = buf.length;
      if (!start || start < 0) start = 0;
      if (!end || end < 0 || end > len) end = len;
      let out = "";
      for (let i = start; i < end; ++i) {
        out += hexSliceLookupTable[buf[i]];
      }
      return out;
    }
    function utf16leSlice(buf, start, end) {
      const bytes = buf.slice(start, end);
      let res = "";
      for (let i = 0; i < bytes.length - 1; i += 2) {
        res += String.fromCharCode(bytes[i] + bytes[i + 1] * 256);
      }
      return res;
    }
    Buffer3.prototype.slice = function slice(start, end) {
      const len = this.length;
      start = ~~start;
      end = end === void 0 ? len : ~~end;
      if (start < 0) {
        start += len;
        if (start < 0) start = 0;
      } else if (start > len) {
        start = len;
      }
      if (end < 0) {
        end += len;
        if (end < 0) end = 0;
      } else if (end > len) {
        end = len;
      }
      if (end < start) end = start;
      const newBuf = this.subarray(start, end);
      Object.setPrototypeOf(newBuf, Buffer3.prototype);
      return newBuf;
    };
    function checkOffset(offset, ext, length) {
      if (offset % 1 !== 0 || offset < 0) throw new RangeError("offset is not uint");
      if (offset + ext > length) throw new RangeError("Trying to access beyond buffer length");
    }
    Buffer3.prototype.readUintLE = Buffer3.prototype.readUIntLE = function readUIntLE(offset, byteLength2, noAssert) {
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) checkOffset(offset, byteLength2, this.length);
      let val = this[offset];
      let mul = 1;
      let i = 0;
      while (++i < byteLength2 && (mul *= 256)) {
        val += this[offset + i] * mul;
      }
      return val;
    };
    Buffer3.prototype.readUintBE = Buffer3.prototype.readUIntBE = function readUIntBE(offset, byteLength2, noAssert) {
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) {
        checkOffset(offset, byteLength2, this.length);
      }
      let val = this[offset + --byteLength2];
      let mul = 1;
      while (byteLength2 > 0 && (mul *= 256)) {
        val += this[offset + --byteLength2] * mul;
      }
      return val;
    };
    Buffer3.prototype.readUint8 = Buffer3.prototype.readUInt8 = function readUInt8(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 1, this.length);
      return this[offset];
    };
    Buffer3.prototype.readUint16LE = Buffer3.prototype.readUInt16LE = function readUInt16LE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 2, this.length);
      return this[offset] | this[offset + 1] << 8;
    };
    Buffer3.prototype.readUint16BE = Buffer3.prototype.readUInt16BE = function readUInt16BE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 2, this.length);
      return this[offset] << 8 | this[offset + 1];
    };
    Buffer3.prototype.readUint32LE = Buffer3.prototype.readUInt32LE = function readUInt32LE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return (this[offset] | this[offset + 1] << 8 | this[offset + 2] << 16) + this[offset + 3] * 16777216;
    };
    Buffer3.prototype.readUint32BE = Buffer3.prototype.readUInt32BE = function readUInt32BE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return this[offset] * 16777216 + (this[offset + 1] << 16 | this[offset + 2] << 8 | this[offset + 3]);
    };
    Buffer3.prototype.readBigUInt64LE = defineBigIntMethod(function readBigUInt64LE(offset) {
      offset = offset >>> 0;
      validateNumber(offset, "offset");
      const first = this[offset];
      const last = this[offset + 7];
      if (first === void 0 || last === void 0) {
        boundsError(offset, this.length - 8);
      }
      const lo = first + this[++offset] * 2 ** 8 + this[++offset] * 2 ** 16 + this[++offset] * 2 ** 24;
      const hi = this[++offset] + this[++offset] * 2 ** 8 + this[++offset] * 2 ** 16 + last * 2 ** 24;
      return BigInt(lo) + (BigInt(hi) << BigInt(32));
    });
    Buffer3.prototype.readBigUInt64BE = defineBigIntMethod(function readBigUInt64BE(offset) {
      offset = offset >>> 0;
      validateNumber(offset, "offset");
      const first = this[offset];
      const last = this[offset + 7];
      if (first === void 0 || last === void 0) {
        boundsError(offset, this.length - 8);
      }
      const hi = first * 2 ** 24 + this[++offset] * 2 ** 16 + this[++offset] * 2 ** 8 + this[++offset];
      const lo = this[++offset] * 2 ** 24 + this[++offset] * 2 ** 16 + this[++offset] * 2 ** 8 + last;
      return (BigInt(hi) << BigInt(32)) + BigInt(lo);
    });
    Buffer3.prototype.readIntLE = function readIntLE(offset, byteLength2, noAssert) {
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) checkOffset(offset, byteLength2, this.length);
      let val = this[offset];
      let mul = 1;
      let i = 0;
      while (++i < byteLength2 && (mul *= 256)) {
        val += this[offset + i] * mul;
      }
      mul *= 128;
      if (val >= mul) val -= Math.pow(2, 8 * byteLength2);
      return val;
    };
    Buffer3.prototype.readIntBE = function readIntBE(offset, byteLength2, noAssert) {
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) checkOffset(offset, byteLength2, this.length);
      let i = byteLength2;
      let mul = 1;
      let val = this[offset + --i];
      while (i > 0 && (mul *= 256)) {
        val += this[offset + --i] * mul;
      }
      mul *= 128;
      if (val >= mul) val -= Math.pow(2, 8 * byteLength2);
      return val;
    };
    Buffer3.prototype.readInt8 = function readInt8(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 1, this.length);
      if (!(this[offset] & 128)) return this[offset];
      return (255 - this[offset] + 1) * -1;
    };
    Buffer3.prototype.readInt16LE = function readInt16LE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 2, this.length);
      const val = this[offset] | this[offset + 1] << 8;
      return val & 32768 ? val | 4294901760 : val;
    };
    Buffer3.prototype.readInt16BE = function readInt16BE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 2, this.length);
      const val = this[offset + 1] | this[offset] << 8;
      return val & 32768 ? val | 4294901760 : val;
    };
    Buffer3.prototype.readInt32LE = function readInt32LE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return this[offset] | this[offset + 1] << 8 | this[offset + 2] << 16 | this[offset + 3] << 24;
    };
    Buffer3.prototype.readInt32BE = function readInt32BE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return this[offset] << 24 | this[offset + 1] << 16 | this[offset + 2] << 8 | this[offset + 3];
    };
    Buffer3.prototype.readBigInt64LE = defineBigIntMethod(function readBigInt64LE(offset) {
      offset = offset >>> 0;
      validateNumber(offset, "offset");
      const first = this[offset];
      const last = this[offset + 7];
      if (first === void 0 || last === void 0) {
        boundsError(offset, this.length - 8);
      }
      const val = this[offset + 4] + this[offset + 5] * 2 ** 8 + this[offset + 6] * 2 ** 16 + (last << 24);
      return (BigInt(val) << BigInt(32)) + BigInt(first + this[++offset] * 2 ** 8 + this[++offset] * 2 ** 16 + this[++offset] * 2 ** 24);
    });
    Buffer3.prototype.readBigInt64BE = defineBigIntMethod(function readBigInt64BE(offset) {
      offset = offset >>> 0;
      validateNumber(offset, "offset");
      const first = this[offset];
      const last = this[offset + 7];
      if (first === void 0 || last === void 0) {
        boundsError(offset, this.length - 8);
      }
      const val = (first << 24) + // Overflow
      this[++offset] * 2 ** 16 + this[++offset] * 2 ** 8 + this[++offset];
      return (BigInt(val) << BigInt(32)) + BigInt(this[++offset] * 2 ** 24 + this[++offset] * 2 ** 16 + this[++offset] * 2 ** 8 + last);
    });
    Buffer3.prototype.readFloatLE = function readFloatLE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return ieee754.read(this, offset, true, 23, 4);
    };
    Buffer3.prototype.readFloatBE = function readFloatBE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 4, this.length);
      return ieee754.read(this, offset, false, 23, 4);
    };
    Buffer3.prototype.readDoubleLE = function readDoubleLE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 8, this.length);
      return ieee754.read(this, offset, true, 52, 8);
    };
    Buffer3.prototype.readDoubleBE = function readDoubleBE(offset, noAssert) {
      offset = offset >>> 0;
      if (!noAssert) checkOffset(offset, 8, this.length);
      return ieee754.read(this, offset, false, 52, 8);
    };
    function checkInt(buf, value, offset, ext, max, min) {
      if (!Buffer3.isBuffer(buf)) throw new TypeError('"buffer" argument must be a Buffer instance');
      if (value > max || value < min) throw new RangeError('"value" argument is out of bounds');
      if (offset + ext > buf.length) throw new RangeError("Index out of range");
    }
    Buffer3.prototype.writeUintLE = Buffer3.prototype.writeUIntLE = function writeUIntLE(value, offset, byteLength2, noAssert) {
      value = +value;
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) {
        const maxBytes = Math.pow(2, 8 * byteLength2) - 1;
        checkInt(this, value, offset, byteLength2, maxBytes, 0);
      }
      let mul = 1;
      let i = 0;
      this[offset] = value & 255;
      while (++i < byteLength2 && (mul *= 256)) {
        this[offset + i] = value / mul & 255;
      }
      return offset + byteLength2;
    };
    Buffer3.prototype.writeUintBE = Buffer3.prototype.writeUIntBE = function writeUIntBE(value, offset, byteLength2, noAssert) {
      value = +value;
      offset = offset >>> 0;
      byteLength2 = byteLength2 >>> 0;
      if (!noAssert) {
        const maxBytes = Math.pow(2, 8 * byteLength2) - 1;
        checkInt(this, value, offset, byteLength2, maxBytes, 0);
      }
      let i = byteLength2 - 1;
      let mul = 1;
      this[offset + i] = value & 255;
      while (--i >= 0 && (mul *= 256)) {
        this[offset + i] = value / mul & 255;
      }
      return offset + byteLength2;
    };
    Buffer3.prototype.writeUint8 = Buffer3.prototype.writeUInt8 = function writeUInt8(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 1, 255, 0);
      this[offset] = value & 255;
      return offset + 1;
    };
    Buffer3.prototype.writeUint16LE = Buffer3.prototype.writeUInt16LE = function writeUInt16LE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 2, 65535, 0);
      this[offset] = value & 255;
      this[offset + 1] = value >>> 8;
      return offset + 2;
    };
    Buffer3.prototype.writeUint16BE = Buffer3.prototype.writeUInt16BE = function writeUInt16BE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 2, 65535, 0);
      this[offset] = value >>> 8;
      this[offset + 1] = value & 255;
      return offset + 2;
    };
    Buffer3.prototype.writeUint32LE = Buffer3.prototype.writeUInt32LE = function writeUInt32LE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 4, 4294967295, 0);
      this[offset + 3] = value >>> 24;
      this[offset + 2] = value >>> 16;
      this[offset + 1] = value >>> 8;
      this[offset] = value & 255;
      return offset + 4;
    };
    Buffer3.prototype.writeUint32BE = Buffer3.prototype.writeUInt32BE = function writeUInt32BE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 4, 4294967295, 0);
      this[offset] = value >>> 24;
      this[offset + 1] = value >>> 16;
      this[offset + 2] = value >>> 8;
      this[offset + 3] = value & 255;
      return offset + 4;
    };
    function wrtBigUInt64LE(buf, value, offset, min, max) {
      checkIntBI(value, min, max, buf, offset, 7);
      let lo = Number(value & BigInt(4294967295));
      buf[offset++] = lo;
      lo = lo >> 8;
      buf[offset++] = lo;
      lo = lo >> 8;
      buf[offset++] = lo;
      lo = lo >> 8;
      buf[offset++] = lo;
      let hi = Number(value >> BigInt(32) & BigInt(4294967295));
      buf[offset++] = hi;
      hi = hi >> 8;
      buf[offset++] = hi;
      hi = hi >> 8;
      buf[offset++] = hi;
      hi = hi >> 8;
      buf[offset++] = hi;
      return offset;
    }
    function wrtBigUInt64BE(buf, value, offset, min, max) {
      checkIntBI(value, min, max, buf, offset, 7);
      let lo = Number(value & BigInt(4294967295));
      buf[offset + 7] = lo;
      lo = lo >> 8;
      buf[offset + 6] = lo;
      lo = lo >> 8;
      buf[offset + 5] = lo;
      lo = lo >> 8;
      buf[offset + 4] = lo;
      let hi = Number(value >> BigInt(32) & BigInt(4294967295));
      buf[offset + 3] = hi;
      hi = hi >> 8;
      buf[offset + 2] = hi;
      hi = hi >> 8;
      buf[offset + 1] = hi;
      hi = hi >> 8;
      buf[offset] = hi;
      return offset + 8;
    }
    Buffer3.prototype.writeBigUInt64LE = defineBigIntMethod(function writeBigUInt64LE(value, offset = 0) {
      return wrtBigUInt64LE(this, value, offset, BigInt(0), BigInt("0xffffffffffffffff"));
    });
    Buffer3.prototype.writeBigUInt64BE = defineBigIntMethod(function writeBigUInt64BE(value, offset = 0) {
      return wrtBigUInt64BE(this, value, offset, BigInt(0), BigInt("0xffffffffffffffff"));
    });
    Buffer3.prototype.writeIntLE = function writeIntLE(value, offset, byteLength2, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) {
        const limit = Math.pow(2, 8 * byteLength2 - 1);
        checkInt(this, value, offset, byteLength2, limit - 1, -limit);
      }
      let i = 0;
      let mul = 1;
      let sub = 0;
      this[offset] = value & 255;
      while (++i < byteLength2 && (mul *= 256)) {
        if (value < 0 && sub === 0 && this[offset + i - 1] !== 0) {
          sub = 1;
        }
        this[offset + i] = (value / mul >> 0) - sub & 255;
      }
      return offset + byteLength2;
    };
    Buffer3.prototype.writeIntBE = function writeIntBE(value, offset, byteLength2, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) {
        const limit = Math.pow(2, 8 * byteLength2 - 1);
        checkInt(this, value, offset, byteLength2, limit - 1, -limit);
      }
      let i = byteLength2 - 1;
      let mul = 1;
      let sub = 0;
      this[offset + i] = value & 255;
      while (--i >= 0 && (mul *= 256)) {
        if (value < 0 && sub === 0 && this[offset + i + 1] !== 0) {
          sub = 1;
        }
        this[offset + i] = (value / mul >> 0) - sub & 255;
      }
      return offset + byteLength2;
    };
    Buffer3.prototype.writeInt8 = function writeInt8(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 1, 127, -128);
      if (value < 0) value = 255 + value + 1;
      this[offset] = value & 255;
      return offset + 1;
    };
    Buffer3.prototype.writeInt16LE = function writeInt16LE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 2, 32767, -32768);
      this[offset] = value & 255;
      this[offset + 1] = value >>> 8;
      return offset + 2;
    };
    Buffer3.prototype.writeInt16BE = function writeInt16BE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 2, 32767, -32768);
      this[offset] = value >>> 8;
      this[offset + 1] = value & 255;
      return offset + 2;
    };
    Buffer3.prototype.writeInt32LE = function writeInt32LE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 4, 2147483647, -2147483648);
      this[offset] = value & 255;
      this[offset + 1] = value >>> 8;
      this[offset + 2] = value >>> 16;
      this[offset + 3] = value >>> 24;
      return offset + 4;
    };
    Buffer3.prototype.writeInt32BE = function writeInt32BE(value, offset, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) checkInt(this, value, offset, 4, 2147483647, -2147483648);
      if (value < 0) value = 4294967295 + value + 1;
      this[offset] = value >>> 24;
      this[offset + 1] = value >>> 16;
      this[offset + 2] = value >>> 8;
      this[offset + 3] = value & 255;
      return offset + 4;
    };
    Buffer3.prototype.writeBigInt64LE = defineBigIntMethod(function writeBigInt64LE(value, offset = 0) {
      return wrtBigUInt64LE(this, value, offset, -BigInt("0x8000000000000000"), BigInt("0x7fffffffffffffff"));
    });
    Buffer3.prototype.writeBigInt64BE = defineBigIntMethod(function writeBigInt64BE(value, offset = 0) {
      return wrtBigUInt64BE(this, value, offset, -BigInt("0x8000000000000000"), BigInt("0x7fffffffffffffff"));
    });
    function checkIEEE754(buf, value, offset, ext, max, min) {
      if (offset + ext > buf.length) throw new RangeError("Index out of range");
      if (offset < 0) throw new RangeError("Index out of range");
    }
    function writeFloat(buf, value, offset, littleEndian, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) {
        checkIEEE754(buf, value, offset, 4, 34028234663852886e22, -34028234663852886e22);
      }
      ieee754.write(buf, value, offset, littleEndian, 23, 4);
      return offset + 4;
    }
    Buffer3.prototype.writeFloatLE = function writeFloatLE(value, offset, noAssert) {
      return writeFloat(this, value, offset, true, noAssert);
    };
    Buffer3.prototype.writeFloatBE = function writeFloatBE(value, offset, noAssert) {
      return writeFloat(this, value, offset, false, noAssert);
    };
    function writeDouble(buf, value, offset, littleEndian, noAssert) {
      value = +value;
      offset = offset >>> 0;
      if (!noAssert) {
        checkIEEE754(buf, value, offset, 8, 17976931348623157e292, -17976931348623157e292);
      }
      ieee754.write(buf, value, offset, littleEndian, 52, 8);
      return offset + 8;
    }
    Buffer3.prototype.writeDoubleLE = function writeDoubleLE(value, offset, noAssert) {
      return writeDouble(this, value, offset, true, noAssert);
    };
    Buffer3.prototype.writeDoubleBE = function writeDoubleBE(value, offset, noAssert) {
      return writeDouble(this, value, offset, false, noAssert);
    };
    Buffer3.prototype.copy = function copy(target, targetStart, start, end) {
      if (!Buffer3.isBuffer(target)) throw new TypeError("argument should be a Buffer");
      if (!start) start = 0;
      if (!end && end !== 0) end = this.length;
      if (targetStart >= target.length) targetStart = target.length;
      if (!targetStart) targetStart = 0;
      if (end > 0 && end < start) end = start;
      if (end === start) return 0;
      if (target.length === 0 || this.length === 0) return 0;
      if (targetStart < 0) {
        throw new RangeError("targetStart out of bounds");
      }
      if (start < 0 || start >= this.length) throw new RangeError("Index out of range");
      if (end < 0) throw new RangeError("sourceEnd out of bounds");
      if (end > this.length) end = this.length;
      if (target.length - targetStart < end - start) {
        end = target.length - targetStart + start;
      }
      const len = end - start;
      if (this === target && typeof Uint8Array.prototype.copyWithin === "function") {
        this.copyWithin(targetStart, start, end);
      } else {
        Uint8Array.prototype.set.call(
          target,
          this.subarray(start, end),
          targetStart
        );
      }
      return len;
    };
    Buffer3.prototype.fill = function fill(val, start, end, encoding) {
      if (typeof val === "string") {
        if (typeof start === "string") {
          encoding = start;
          start = 0;
          end = this.length;
        } else if (typeof end === "string") {
          encoding = end;
          end = this.length;
        }
        if (encoding !== void 0 && typeof encoding !== "string") {
          throw new TypeError("encoding must be a string");
        }
        if (typeof encoding === "string" && !Buffer3.isEncoding(encoding)) {
          throw new TypeError("Unknown encoding: " + encoding);
        }
        if (val.length === 1) {
          const code = val.charCodeAt(0);
          if (encoding === "utf8" && code < 128 || encoding === "latin1") {
            val = code;
          }
        }
      } else if (typeof val === "number") {
        val = val & 255;
      } else if (typeof val === "boolean") {
        val = Number(val);
      }
      if (start < 0 || this.length < start || this.length < end) {
        throw new RangeError("Out of range index");
      }
      if (end <= start) {
        return this;
      }
      start = start >>> 0;
      end = end === void 0 ? this.length : end >>> 0;
      if (!val) val = 0;
      let i;
      if (typeof val === "number") {
        for (i = start; i < end; ++i) {
          this[i] = val;
        }
      } else {
        const bytes = Buffer3.isBuffer(val) ? val : Buffer3.from(val, encoding);
        const len = bytes.length;
        if (len === 0) {
          throw new TypeError('The value "' + val + '" is invalid for argument "value"');
        }
        for (i = 0; i < end - start; ++i) {
          this[i + start] = bytes[i % len];
        }
      }
      return this;
    };
    var errors = {};
    function E(sym, getMessage, Base) {
      errors[sym] = class NodeError extends Base {
        constructor() {
          super();
          Object.defineProperty(this, "message", {
            value: getMessage.apply(this, arguments),
            writable: true,
            configurable: true
          });
          this.name = `${this.name} [${sym}]`;
          this.stack;
          delete this.name;
        }
        get code() {
          return sym;
        }
        set code(value) {
          Object.defineProperty(this, "code", {
            configurable: true,
            enumerable: true,
            value,
            writable: true
          });
        }
        toString() {
          return `${this.name} [${sym}]: ${this.message}`;
        }
      };
    }
    E(
      "ERR_BUFFER_OUT_OF_BOUNDS",
      function(name) {
        if (name) {
          return `${name} is outside of buffer bounds`;
        }
        return "Attempt to access memory outside buffer bounds";
      },
      RangeError
    );
    E(
      "ERR_INVALID_ARG_TYPE",
      function(name, actual) {
        return `The "${name}" argument must be of type number. Received type ${typeof actual}`;
      },
      TypeError
    );
    E(
      "ERR_OUT_OF_RANGE",
      function(str, range, input) {
        let msg = `The value of "${str}" is out of range.`;
        let received = input;
        if (Number.isInteger(input) && Math.abs(input) > 2 ** 32) {
          received = addNumericalSeparator(String(input));
        } else if (typeof input === "bigint") {
          received = String(input);
          if (input > BigInt(2) ** BigInt(32) || input < -(BigInt(2) ** BigInt(32))) {
            received = addNumericalSeparator(received);
          }
          received += "n";
        }
        msg += ` It must be ${range}. Received ${received}`;
        return msg;
      },
      RangeError
    );
    function addNumericalSeparator(val) {
      let res = "";
      let i = val.length;
      const start = val[0] === "-" ? 1 : 0;
      for (; i >= start + 4; i -= 3) {
        res = `_${val.slice(i - 3, i)}${res}`;
      }
      return `${val.slice(0, i)}${res}`;
    }
    function checkBounds(buf, offset, byteLength2) {
      validateNumber(offset, "offset");
      if (buf[offset] === void 0 || buf[offset + byteLength2] === void 0) {
        boundsError(offset, buf.length - (byteLength2 + 1));
      }
    }
    function checkIntBI(value, min, max, buf, offset, byteLength2) {
      if (value > max || value < min) {
        const n = typeof min === "bigint" ? "n" : "";
        let range;
        if (byteLength2 > 3) {
          if (min === 0 || min === BigInt(0)) {
            range = `>= 0${n} and < 2${n} ** ${(byteLength2 + 1) * 8}${n}`;
          } else {
            range = `>= -(2${n} ** ${(byteLength2 + 1) * 8 - 1}${n}) and < 2 ** ${(byteLength2 + 1) * 8 - 1}${n}`;
          }
        } else {
          range = `>= ${min}${n} and <= ${max}${n}`;
        }
        throw new errors.ERR_OUT_OF_RANGE("value", range, value);
      }
      checkBounds(buf, offset, byteLength2);
    }
    function validateNumber(value, name) {
      if (typeof value !== "number") {
        throw new errors.ERR_INVALID_ARG_TYPE(name, "number", value);
      }
    }
    function boundsError(value, length, type) {
      if (Math.floor(value) !== value) {
        validateNumber(value, type);
        throw new errors.ERR_OUT_OF_RANGE(type || "offset", "an integer", value);
      }
      if (length < 0) {
        throw new errors.ERR_BUFFER_OUT_OF_BOUNDS();
      }
      throw new errors.ERR_OUT_OF_RANGE(
        type || "offset",
        `>= ${type ? 1 : 0} and <= ${length}`,
        value
      );
    }
    var INVALID_BASE64_RE = /[^+/0-9A-Za-z-_]/g;
    function base64clean(str) {
      str = str.split("=")[0];
      str = str.trim().replace(INVALID_BASE64_RE, "");
      if (str.length < 2) return "";
      while (str.length % 4 !== 0) {
        str = str + "=";
      }
      return str;
    }
    function utf8ToBytes(string, units) {
      units = units || Infinity;
      let codePoint;
      const length = string.length;
      let leadSurrogate = null;
      const bytes = [];
      for (let i = 0; i < length; ++i) {
        codePoint = string.charCodeAt(i);
        if (codePoint > 55295 && codePoint < 57344) {
          if (!leadSurrogate) {
            if (codePoint > 56319) {
              if ((units -= 3) > -1) bytes.push(239, 191, 189);
              continue;
            } else if (i + 1 === length) {
              if ((units -= 3) > -1) bytes.push(239, 191, 189);
              continue;
            }
            leadSurrogate = codePoint;
            continue;
          }
          if (codePoint < 56320) {
            if ((units -= 3) > -1) bytes.push(239, 191, 189);
            leadSurrogate = codePoint;
            continue;
          }
          codePoint = (leadSurrogate - 55296 << 10 | codePoint - 56320) + 65536;
        } else if (leadSurrogate) {
          if ((units -= 3) > -1) bytes.push(239, 191, 189);
        }
        leadSurrogate = null;
        if (codePoint < 128) {
          if ((units -= 1) < 0) break;
          bytes.push(codePoint);
        } else if (codePoint < 2048) {
          if ((units -= 2) < 0) break;
          bytes.push(
            codePoint >> 6 | 192,
            codePoint & 63 | 128
          );
        } else if (codePoint < 65536) {
          if ((units -= 3) < 0) break;
          bytes.push(
            codePoint >> 12 | 224,
            codePoint >> 6 & 63 | 128,
            codePoint & 63 | 128
          );
        } else if (codePoint < 1114112) {
          if ((units -= 4) < 0) break;
          bytes.push(
            codePoint >> 18 | 240,
            codePoint >> 12 & 63 | 128,
            codePoint >> 6 & 63 | 128,
            codePoint & 63 | 128
          );
        } else {
          throw new Error("Invalid code point");
        }
      }
      return bytes;
    }
    function asciiToBytes(str) {
      const byteArray = [];
      for (let i = 0; i < str.length; ++i) {
        byteArray.push(str.charCodeAt(i) & 255);
      }
      return byteArray;
    }
    function utf16leToBytes(str, units) {
      let c, hi, lo;
      const byteArray = [];
      for (let i = 0; i < str.length; ++i) {
        if ((units -= 2) < 0) break;
        c = str.charCodeAt(i);
        hi = c >> 8;
        lo = c % 256;
        byteArray.push(lo);
        byteArray.push(hi);
      }
      return byteArray;
    }
    function base64ToBytes(str) {
      return base64.toByteArray(base64clean(str));
    }
    function blitBuffer(src, dst, offset, length) {
      let i;
      for (i = 0; i < length; ++i) {
        if (i + offset >= dst.length || i >= src.length) break;
        dst[i + offset] = src[i];
      }
      return i;
    }
    function isInstance(obj, type) {
      return obj instanceof type || obj != null && obj.constructor != null && obj.constructor.name != null && obj.constructor.name === type.name;
    }
    function numberIsNaN(obj) {
      return obj !== obj;
    }
    var hexSliceLookupTable = (function() {
      const alphabet = "0123456789abcdef";
      const table = new Array(256);
      for (let i = 0; i < 16; ++i) {
        const i16 = i * 16;
        for (let j = 0; j < 16; ++j) {
          table[i16 + j] = alphabet[i] + alphabet[j];
        }
      }
      return table;
    })();
    function defineBigIntMethod(fn) {
      return typeof BigInt === "undefined" ? BufferBigIntNotDefined : fn;
    }
    function BufferBigIntNotDefined() {
      throw new Error("BigInt not supported");
    }
  }
});

// web/buffer-shim.js
var import_buffer;
var init_buffer_shim = __esm({
  "web/buffer-shim.js"() {
    import_buffer = __toESM(require_buffer(), 1);
  }
});

// web/entitlement-entry.js
init_buffer_shim();

// src/entitlement/rule-pack.js
init_buffer_shim();

// rules/entitlement/ES-LEY-3-2004.json
var ES_LEY_3_2004_default = {
  rule_pack_version: "ES-LEY-3-2004-v1.1.0",
  jurisdiction: "ES",
  currency: "EUR",
  phase: 1,
  description: "Spanish Commercial Late-Payment Interest & \u20AC40 Fixed Recovery-Cost Compensation Rule Pack (Ley 3/2004)",
  verification_status: "VERIFIED_PRIMARY_BOE_TS",
  primary_statute: "Ley 3/2004, de 29 de diciembre (BOE-A-2004-21830), amended by Ley 15/2010, RDL 4/2013, Ley 11/2013, Ley 17/2014, Ley 18/2022, RD 238/2026",
  scope_exclusions: {
    debtor_types_excluded: ["CONSUMER", "PUBLIC_ADMINISTRATION"],
    insolvency_statuses_excluded: ["CONCURSO_INCOADO", "INSOLVENCY_ACTIVE", "CONCURSO_CONVENIO", "PRECONCURSO_ART_585"],
    payment_instrument_regimes_excluded: ["CAMBIARIO_CHEQUE", "CAMBIARIO_PAGARE", "CAMBIARIO_LETRA"],
    transaction_types_special_excluded: ["RETAIL_SPECIAL_REGIME", "AGRIFOOD_SPECIAL_REGIME", "DAMAGE_INDEMNITY_INSURANCE"],
    supported_transaction_types: ["GOODS_DELIVERY", "SERVICE_PROVISION", "UTILITIES_SUPPLY", "PERIODIC_GROUPED_REQUIRES_REVIEW"]
  },
  payment_terms_art_4: {
    default_days: 30,
    acceptance_max_days: 30,
    contractual_max_days: 60,
    periodic_grouping_max_span_days: 15,
    require_delivery_or_acceptance_anchor: true
  },
  fixed_compensation_art_8: {
    amount_cents: 4e3,
    counting_unit: "PER_OVERDUE_INVOICE_C_585_20",
    shared_debt_unit_action: "REVIEW_REQUIRED",
    legal_basis: "Ley 3/2004 Art. 8.1; Directive 2011/7/EU Art. 6; CJEU C-585/20; STS 5012/2025"
  },
  abusive_clauses_art_9_1: {
    presumptive_abusive_ratio_numerator: 30,
    presumptive_abusive_ratio_denominator: 100,
    requires_counsel_clearance_below_ratio_numerator: 100,
    requires_counsel_clearance_below_ratio_denominator: 100,
    clause_text_reference: "Ley 3/2004 Art. 9.1: ser\xE1 abusivo cuando el inter\xE9s pactado sea un 70 por ciento inferior al inter\xE9s legal de demora (<= 30% del tipo legal)"
  },
  limitation_periods: {
    art_1967_4_days: 1095,
    art_1964_2_days: 1825,
    sts_756_2026_ref: "STS 756/2026 (19/05/2026): 3-year Art. 1967.4a CC for merchant goods sales in distinto trafico; 5-year Art. 1964.2 CC for mismo trafico & general services",
    sts_1514_2025_ref: "STS 1514/2025 (29/10/2025): 3-year Art. 1967.4a CC in civil utility/supply contracts"
  },
  office_threshold: {
    annual_threshold_cents: 5e4,
    requires_complete_12m: true,
    proposed_annual_subscription_cents: null
  },
  provisional_conventions: {
    signoff_status: "BLOCKED_PENDING_LEGAL_DECISION",
    "DEC-01": { rule: "DUE_DATE_PLUS_1_CALENDAR_DAY", basis: "Art. 5 Ley 3/2004; Art. 5.1 C\xF3digo Civil" },
    "DEC-02": { rule: "VALUE_DATE_PRIORITY_INCLUSIVE_END_REVERSALS_HOLD", basis: "CJEU C-306/06; Art. 1170 CC" },
    "DEC-03": { rule: "ACTUAL_ACTUAL_CALENDAR_YEAR_365_OR_366", basis: "Calendar-year Gregorian split (366 leap year, 365 standard)" },
    "DEC-04": { rule: "VAT_INCLUSIVE_GROSS_PRINCIPAL", basis: "Directive 2011/7/EU Art. 2(8); CJEU C-585/20" },
    "DEC-05": { rule: "EXACT_RATIONAL_INVOICE_SUM_ROUND_HALF_UP", basis: "Ley 46/1998 Art. 11" },
    "DEC-06": { rule: "CONTRACTUAL_RATE_PRECEDENCE_ART_9_1_30PCT_FLOOR_AND_100PCT_COUNSEL_GATE", basis: "Arts. 7.1, 7.2, 9.1 Ley 3/2004" },
    "DEC-07": { rule: "PER_INVOICE_40_EUR_SHARED_DEBT_UNIT_HELD", basis: "Art. 8.1 Ley 3/2004; C-585/20; STS 5012/2025" },
    "DEC-08": { rule: "EX_NUNC_REBATE_RETURN_OFFSET_EX_TUNC_HELD", basis: "Arts. 1195-1202 CC; non-cash never cash recovered" },
    "DEC-09": { rule: "COMMERCIAL_PRINCIPAL_FIRST_NO_COMPOUNDING", basis: "Simple daily accrual; Art. 1173 CC sensitivity reported separately" },
    "DEC-10": { rule: "IRPF_WITHHOLDING_ROUTES_REVIEW_REQUIRED", basis: "LIRPF Art. 99 vs Directive 2011/7/EU Art. 2(8)" },
    "DEC-11": { rule: "DIFFERENTIATED_1095D_PRESCRIPTION_ADVISORY_AND_NULL_PRICE_LOCK", basis: "STS 756/2026, STS 1514/2025, Owner Part I.2" }
  },
  statutory_rates: [
    {
      rate_id: "ES-LEY3-2024-H1",
      jurisdiction: "ES",
      rate_type: "STATUTORY_LEY_3_2004",
      annual_percentage: "12.50",
      ecb_mro_percentage: "4.50",
      statutory_margin_percentage: "8.00",
      rate_scaled_micros: 125e3,
      effective_start_date: "2024-01-01",
      effective_end_date: "2024-06-30",
      publication_reference: "BOE-A-2023-26709",
      publication_date: "2023-12-29",
      source_evidence: "Resoluci\xF3n de 28 de diciembre de 2023, Secretar\xEDa General del Tesoro y Financiaci\xF3n Internacional (BOE n\xFAm. 311, p\xE1g. 176919)",
      verification_status: "VERIFIED_PRIMARY_BOE",
      rule_pack_version: "ES-LEY-3-2004-v1.1.0"
    },
    {
      rate_id: "ES-LEY3-2024-H2",
      jurisdiction: "ES",
      rate_type: "STATUTORY_LEY_3_2004",
      annual_percentage: "12.25",
      ecb_mro_percentage: "4.25",
      statutory_margin_percentage: "8.00",
      rate_scaled_micros: 122500,
      effective_start_date: "2024-07-01",
      effective_end_date: "2024-12-31",
      publication_reference: "BOE-A-2024-13089",
      publication_date: "2024-06-28",
      source_evidence: "Resoluci\xF3n de 27 de junio de 2024, Secretar\xEDa General del Tesoro y Financiaci\xF3n Internacional",
      verification_status: "VERIFIED_PRIMARY_BOE",
      rule_pack_version: "ES-LEY-3-2004-v1.1.0"
    },
    {
      rate_id: "ES-LEY3-2025-H1",
      jurisdiction: "ES",
      rate_type: "STATUTORY_LEY_3_2004",
      annual_percentage: "11.15",
      ecb_mro_percentage: "3.15",
      statutory_margin_percentage: "8.00",
      rate_scaled_micros: 111500,
      effective_start_date: "2025-01-01",
      effective_end_date: "2025-06-30",
      publication_reference: "BOE-A-2024-27618",
      publication_date: "2024-12-31",
      source_evidence: "Resoluci\xF3n de diciembre de 2024, Secretar\xEDa General del Tesoro y Financiaci\xF3n Internacional",
      verification_status: "VERIFIED_PRIMARY_BOE",
      rule_pack_version: "ES-LEY-3-2004-v1.1.0"
    },
    {
      rate_id: "ES-LEY3-2025-H2",
      jurisdiction: "ES",
      rate_type: "STATUTORY_LEY_3_2004",
      annual_percentage: "10.15",
      ecb_mro_percentage: "2.15",
      statutory_margin_percentage: "8.00",
      rate_scaled_micros: 101500,
      effective_start_date: "2025-07-01",
      effective_end_date: "2025-12-31",
      publication_reference: "BOE-A-2025-13217",
      publication_date: "2025-06-28",
      source_evidence: "Resoluci\xF3n de junio de 2025, Secretar\xEDa General del Tesoro y Financiaci\xF3n Internacional",
      verification_status: "VERIFIED_PRIMARY_BOE",
      rule_pack_version: "ES-LEY-3-2004-v1.1.0"
    },
    {
      rate_id: "ES-LEY3-2026-H1",
      jurisdiction: "ES",
      rate_type: "STATUTORY_LEY_3_2004",
      annual_percentage: "10.15",
      ecb_mro_percentage: "2.15",
      statutory_margin_percentage: "8.00",
      rate_scaled_micros: 101500,
      effective_start_date: "2026-01-01",
      effective_end_date: "2026-06-30",
      publication_reference: "BOE-A-2025-27201",
      publication_date: "2025-12-31",
      source_evidence: "Resoluci\xF3n de 23 de diciembre de 2025, Secretar\xEDa General del Tesoro y Financiaci\xF3n Internacional (BOE n\xFAm. 315, p\xE1g. 181145)",
      verification_status: "VERIFIED_PRIMARY_BOE",
      rule_pack_version: "ES-LEY-3-2004-v1.1.0"
    },
    {
      rate_id: "ES-LEY3-2026-H2",
      jurisdiction: "ES",
      rate_type: "STATUTORY_LEY_3_2004",
      annual_percentage: "10.40",
      ecb_mro_percentage: "2.40",
      statutory_margin_percentage: "8.00",
      rate_scaled_micros: 104e3,
      effective_start_date: "2026-07-01",
      effective_end_date: "2026-12-31",
      publication_reference: "BOE-A-2026-14327",
      publication_date: "2026-07-01",
      source_evidence: "Resoluci\xF3n de 30 de junio de 2026, Secretar\xEDa General del Tesoro y Financiaci\xF3n Internacional (BOE n\xFAm. 159, p\xE1g. 91237)",
      verification_status: "VERIFIED_PRIMARY_BOE",
      rule_pack_version: "ES-LEY-3-2004-v1.1.0"
    }
  ]
};

// src/entitlement/dates.js
init_buffer_shim();
var MS_PER_DAY = 864e5;
function isLeapYear(year) {
  return year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
}
function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}
function yearDayBasis(year) {
  return isLeapYear(year) ? 366 : 365;
}
function parseIsoDateStrict(iso) {
  if (typeof iso !== "string") return { ok: false, error: "REJ_INVALID_CALENDAR_DATE" };
  const s = iso.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return { ok: false, error: "REJ_INVALID_CALENDAR_DATE", raw: iso };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return { ok: false, error: "REJ_INVALID_CALENDAR_DATE", raw: iso };
  }
  const epochDays = Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
  return { ok: true, iso: s, year, month, day, epochDays };
}
function formatEpochDaysUtc(epochDays) {
  const d = new Date(epochDays * MS_PER_DAY);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function addUtcDays(iso, deltaDays) {
  const p = parseIsoDateStrict(iso);
  if (!p.ok) throw new RangeError(`Invalid ISO date: ${iso}`);
  return formatEpochDaysUtc(p.epochDays + deltaDays);
}
function diffUtcDays(startIso, endIso) {
  const s = parseIsoDateStrict(startIso);
  const e = parseIsoDateStrict(endIso);
  if (!s.ok || !e.ok) throw new RangeError(`Invalid ISO date diff: ${startIso} .. ${endIso}`);
  return e.epochDays - s.epochDays;
}
function cmpIsoDate(a, b) {
  const d = diffUtcDays(b, a);
  return d < 0 ? -1 : d > 0 ? 1 : 0;
}

// src/entitlement/rule-pack.js
var ES_RULE_PACK = ES_LEY_3_2004_default;
var REQUIRED_RATE_FIELDS = [
  "rate_id",
  "jurisdiction",
  "rate_type",
  "annual_percentage",
  "rate_scaled_micros",
  "effective_start_date",
  "effective_end_date",
  "publication_reference",
  "publication_date",
  "source_evidence",
  "verification_status",
  "rule_pack_version"
];
function validateRulePack(pack = ES_RULE_PACK) {
  if (!pack || !Array.isArray(pack.statutory_rates) || pack.statutory_rates.length === 0) {
    return { ok: false, error: "EMPTY_STATUTORY_RATES" };
  }
  const sorted = [...pack.statutory_rates].sort(
    (a, b) => cmpIsoDate(a.effective_start_date, b.effective_start_date)
  );
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    for (const f of REQUIRED_RATE_FIELDS) {
      if (r[f] === void 0 || r[f] === null || r[f] === "") {
        return { ok: false, error: `MISSING_RATE_FIELD_${f}`, rate_id: r.rate_id };
      }
    }
    if (r.verification_status !== "VERIFIED_PRIMARY_BOE") {
      return { ok: false, error: "UNVERIFIED_RATE_RECORD", rate_id: r.rate_id };
    }
    const s = parseIsoDateStrict(r.effective_start_date);
    const e = parseIsoDateStrict(r.effective_end_date);
    if (!s.ok || !e.ok || cmpIsoDate(s.iso, e.iso) > 0) {
      return { ok: false, error: "INVALID_RATE_PERIOD", rate_id: r.rate_id };
    }
    if (i > 0 && cmpIsoDate(sorted[i - 1].effective_end_date, r.effective_start_date) >= 0) {
      return { ok: false, error: "OVERLAPPING_RATE_PERIOD", rate_id: r.rate_id };
    }
  }
  return { ok: true, count: sorted.length };
}
function findStatutoryRateForDate(isoDate, pack = ES_RULE_PACK) {
  for (const r of pack.statutory_rates) {
    if (r.verification_status !== "VERIFIED_PRIMARY_BOE") continue;
    if (cmpIsoDate(r.effective_start_date, isoDate) <= 0 && cmpIsoDate(isoDate, r.effective_end_date) <= 0) {
      return r;
    }
  }
  return null;
}
function resolveStatutoryIntervals(startIso, endIso, pack = ES_RULE_PACK) {
  if (cmpIsoDate(startIso, endIso) > 0) return { ok: true, intervals: [] };
  const intervals = [];
  let cursor = startIso;
  while (cmpIsoDate(cursor, endIso) <= 0) {
    const rate = findStatutoryRateForDate(cursor, pack);
    if (!rate) {
      return {
        ok: false,
        error: "ERR_MISSING_OFFICIAL_STATUTORY_RATE_FOR_PERIOD",
        missingDate: cursor
      };
    }
    const year = parseIsoDateStrict(cursor).year;
    const yearEnd = `${year}-12-31`;
    let segEnd = endIso;
    if (cmpIsoDate(rate.effective_end_date, segEnd) < 0) segEnd = rate.effective_end_date;
    if (cmpIsoDate(yearEnd, segEnd) < 0) segEnd = yearEnd;
    intervals.push({
      start_date: cursor,
      end_date: segEnd,
      year_basis: yearDayBasis(year),
      rate_record: rate
    });
    if (cmpIsoDate(segEnd, endIso) === 0) break;
    cursor = addUtcDays(segEnd, 1);
  }
  return { ok: true, intervals };
}

// src/entitlement/engine.js
init_buffer_shim();

// src/loop/sha256.js
init_buffer_shim();
var K = new Uint32Array([1116352408, 1899447441, 3049323471, 3921009573, 961987163, 1508970993, 2453635748, 2870763221, 3624381080, 310598401, 607225278, 1426881987, 1925078388, 2162078206, 2614888103, 3248222580, 3835390401, 4022224774, 264347078, 604807628, 770255983, 1249150122, 1555081692, 1996064986, 2554220882, 2821834349, 2952996808, 3210313671, 3336571891, 3584528711, 113926993, 338241895, 666307205, 773529912, 1294757372, 1396182291, 1695183700, 1986661051, 2177026350, 2456956037, 2730485921, 2820302411, 3259730800, 3345764771, 3516065817, 3600352804, 4094571909, 275423344, 430227734, 506948616, 659060556, 883997877, 958139571, 1322822218, 1537002063, 1747873779, 1955562222, 2024104815, 2227730452, 2361852424, 2428436474, 2756734187, 3204031479, 3329325298]);
function sha256(str) {
  const msg = new TextEncoder().encode(String(str)), l = msg.length, n = (l + 8 >> 6) + 1 << 6, buf = new Uint8Array(n);
  buf.set(msg);
  buf[l] = 128;
  const dv = new DataView(buf.buffer);
  dv.setUint32(n - 8, Math.floor(l * 8 / 4294967296));
  dv.setUint32(n - 4, l * 8 >>> 0);
  const H = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]), w = new Uint32Array(64);
  const rr = (x, c) => x >>> c | x << 32 - c;
  for (let o = 0; o < n; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const a2 = rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ w[i - 15] >>> 3, b2 = rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ w[i - 2] >>> 10;
      w[i] = w[i - 16] + a2 + w[i - 7] + b2 >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = h + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] >>> 0, t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + (a & b ^ a & c ^ b & c) >>> 0;
      h = g;
      g = f;
      f = e;
      e = d + t1 >>> 0;
      d = c;
      c = b;
      b = a;
      a = t1 + t2 >>> 0;
    }
    H[0] += a;
    H[1] += b;
    H[2] += c;
    H[3] += d;
    H[4] += e;
    H[5] += f;
    H[6] += g;
    H[7] += h;
  }
  return [...H].map((x) => x.toString(16).padStart(8, "0")).join("");
}

// src/entitlement/rational.js
init_buffer_shim();
function absBigInt(v) {
  return v < 0n ? -v : v;
}
function gcdBigInt(a, b) {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}
function makeRational(num, den = 1n) {
  const n = BigInt(num);
  const d = BigInt(den);
  if (d === 0n) throw new RangeError("Division by zero in rational");
  if (n === 0n) return { num: 0n, den: 1n };
  const sign = d < 0n ? -1n : 1n;
  const sn = n * sign;
  const sd = d * sign;
  const g = gcdBigInt(sn, sd);
  return { num: sn / g, den: sd / g };
}
var ZERO_RATIONAL = { num: 0n, den: 1n };
function addRational(a, b) {
  return makeRational(a.num * b.den + b.num * a.den, a.den * b.den);
}
function formatRational(r) {
  if (r.num === 0n) return "0";
  return r.den === 1n ? String(r.num) : `${r.num}/${r.den}`;
}
function roundHalfUpToBigInt(r) {
  if (r.num === 0n) return 0n;
  if (r.num < 0n) {
    return -roundHalfUpToBigInt({ num: -r.num, den: r.den });
  }
  return (2n * r.num + r.den) / (2n * r.den);
}
function formatEur6dpFromCentsRational(r) {
  if (r.num < 0n) {
    return "-" + formatEur6dpFromCentsRational({ num: -r.num, den: r.den });
  }
  const microEur = roundHalfUpToBigInt(makeRational(r.num * 10000n, r.den));
  const whole = microEur / 1000000n;
  const frac = (microEur % 1000000n).toString().padStart(6, "0");
  return `${whole}.${frac}`;
}
function formatCentsToEur(cents) {
  const c = BigInt(cents);
  const neg = c < 0n;
  const absC = neg ? -c : c;
  const whole = absC / 100n;
  const dec = (absC % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${dec}`;
}
function parseRatePctToMicros(raw) {
  if (raw === null || raw === void 0) return { ok: false, error: "MISSING_RATE" };
  const s = String(raw).trim();
  const m = /^(\d+)(?:\.(\d{1,4}))?$/.exec(s);
  if (!m) return { ok: false, error: "INVALID_RATE_FORMAT", raw: s };
  const whole = BigInt(m[1]);
  const frac = (m[2] || "").padEnd(4, "0");
  return { ok: true, micros: whole * 10000n + BigInt(frac), normalized: `${whole}.${(m[2] || "").padEnd(2, "0").slice(0, Math.max(2, (m[2] || "").length))}` };
}
function parseStrictMonetaryToCents(raw, decimalProfile = "STRICT_ISO_DOT") {
  if (typeof raw === "bigint") {
    return { ok: true, cents: raw };
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      return { ok: false, error: "NON_INTEGER_JS_NUMBER_FORBIDDEN" };
    }
    return { ok: true, cents: BigInt(raw) };
  }
  if (raw === null || raw === void 0) {
    return { ok: false, error: "MISSING_AMOUNT" };
  }
  const trimmed = String(raw).trim().replace(/\s+/g, "").replace(/€|EUR$/i, "").replace(/^€/, "");
  if (!trimmed) return { ok: false, error: "EMPTY_AMOUNT" };
  if (decimalProfile === "STRICT_SPANISH_COMMA") {
    if (/^-?\d+$/.test(trimmed)) return { ok: true, cents: BigInt(trimmed) * 100n };
    if (/^-?\d{1,3}(?:\.\d{3})*,\d{1,2}$/.test(trimmed) || /^-?\d+,\d{1,2}$/.test(trimmed)) {
      const neg = trimmed.startsWith("-");
      const unsigned = (neg ? trimmed.slice(1) : trimmed).replace(/\./g, "");
      const [w, f = ""] = unsigned.split(",");
      const cents = BigInt(w) * 100n + BigInt(f.padEnd(2, "0"));
      return { ok: true, cents: neg ? -cents : cents };
    }
    return { ok: false, error: "REJ_AMBIGUOUS_DECIMAL_SEPARATOR", raw: trimmed };
  }
  if (/^-?\d+$/.test(trimmed)) {
    return { ok: true, cents: BigInt(trimmed) * 100n };
  }
  const isoDot = /^(-?)(\d+)\.(\d{1,2})$/.exec(trimmed);
  if (isoDot) {
    const cents = BigInt(isoDot[2]) * 100n + BigInt(isoDot[3].padEnd(2, "0"));
    return { ok: true, cents: isoDot[1] ? -cents : cents };
  }
  return { ok: false, error: "REJ_AMBIGUOUS_DECIMAL_SEPARATOR", raw: trimmed };
}
function computeSegmentExactCentsRational({ principalCents, rateScaledMicros, days, yearBasis }) {
  return makeRational(
    BigInt(principalCents) * BigInt(rateScaledMicros) * BigInt(days),
    1000000n * BigInt(yearBasis)
  );
}

// src/entitlement/engine.js
function normalizeInvoiceNumber(raw) {
  return String(raw || "").trim().toUpperCase().replace(/\s+/g, "");
}
function buildCanonicalInvoiceKey(inv) {
  return [
    String(inv.office_id || "").trim(),
    String(inv.end_client_id || "").trim(),
    String(inv.creditor_id || inv.end_client_id || "").trim(),
    normalizeInvoiceNumber(inv.invoice_number || inv.invoice_id),
    String(inv.invoice_issue_date || "").trim()
  ].join("|");
}
function stableReasonList(arr) {
  return Array.from(new Set(arr.filter(Boolean)));
}
function emptyMonetary(note) {
  return {
    currency: "EUR",
    potential_interest_cents: 0n,
    verified_interest_cents: 0n,
    rounding_residual_cents: 0n,
    total_potential_entitlement_cents: 0n,
    total_verified_entitlement_cents: 0n,
    bank_cash_recovered_cents: 0n,
    non_cash_settlement_cents: 0n,
    exact_total_fraction: "0",
    exact_total_eur_6dp: "0.000000",
    note_on_blocking_conventions: note || "Provisional exact-rational oracle under Phase 0 recommended DEC-* conventions; locked only after Legal Counsel & Owner sign-off."
  };
}
function emptyFixed(basis = "NOT_ELIGIBLE") {
  return {
    currency: "EUR",
    potential_fixed_compensation_cents: 0n,
    verified_fixed_compensation_cents: 0n,
    counting_unit_basis: basis
  };
}
function buildResult({
  entitlementId,
  canonicalKey,
  inv,
  pack,
  classification,
  dueDate,
  timeline = [],
  periods = [],
  monetary,
  fixed,
  evidenceRefs = [],
  reasonCodes = [],
  limitationNotice = null,
  conventionSensitivity = null,
  lifecycleStatus = "IDENTIFIED"
}) {
  const rulePackVersion = pack.rule_pack_version;
  const payloadForHash = JSON.stringify({
    entitlementId,
    canonicalKey,
    rulePackVersion,
    classification,
    dueDate,
    periods: periods.map((p) => ({
      s: p.start_date,
      e: p.end_date,
      d: p.days,
      y: p.year_basis,
      r: p.annual_rate_pct,
      p: String(p.principal_cents),
      f: p.exact_rational_fraction
    })),
    vInt: String(monetary.verified_interest_cents),
    pInt: String(monetary.potential_interest_cents),
    v40: String(fixed.verified_fixed_compensation_cents),
    p40: String(fixed.potential_fixed_compensation_cents)
  });
  return {
    entitlement_id: entitlementId,
    canonical_invoice_key: canonicalKey,
    office_id: inv.office_id,
    end_client_id: inv.end_client_id,
    invoice_id: inv.invoice_id,
    invoice_number: inv.invoice_number,
    rule_pack_version: rulePackVersion,
    applicable_law: inv.applicable_law,
    lifecycle_status: lifecycleStatus,
    classification,
    due_date: dueDate,
    principal_timeline: timeline,
    interest_periods: periods,
    monetary_values: monetary,
    fixed_compensation: fixed,
    limitation_notice: limitationNotice,
    convention_sensitivity: conventionSensitivity,
    evidence_record: {
      entitlement_id: entitlementId,
      office_id: inv.office_id,
      end_client_id: inv.end_client_id,
      invoice_canonical_key: canonicalKey,
      source_file_hashes: inv.source_file_id ? [sha256(String(inv.source_file_id))] : [],
      applicable_rule_pack_version: rulePackVersion,
      blocking_convention_disclosures: [
        "DEC-01:DUE+1",
        "DEC-02:VALUE_DATE_INCLUSIVE",
        "DEC-03:ACTUAL_ACTUAL_365_366",
        "DEC-04:VAT_INCLUSIVE",
        "DEC-05:INVOICE_ROUND_HALF_UP",
        "DEC-06:ART_9_1_30PCT_100PCT",
        "DEC-07:PER_INVOICE_40_C_585_20",
        "DEC-08:EX_NUNC_ADJUSTMENTS",
        "DEC-09:PRINCIPAL_FIRST_NO_COMPOUND",
        "DEC-10:IRPF_HELD_REVIEW",
        "DEC-11:DIFFERENTIATED_PRESCRIPTION"
      ],
      due_date_derivation: dueDate,
      principal_timeline_count: timeline.length,
      interest_period_count: periods.length,
      non_cash_settlement_cents: monetary.non_cash_settlement_cents,
      bank_cash_recovered_cents: monetary.bank_cash_recovered_cents,
      verified_total_cents: monetary.total_verified_entitlement_cents,
      potential_total_cents: monetary.total_potential_entitlement_cents,
      human_review_required: classification.financial_state === "POTENTIAL" || classification.operational_status === "REVIEW_REQUIRED" || classification.operational_status === "INSUFFICIENT_DATA",
      evidence_references: stableReasonList(evidenceRefs),
      reason_codes: stableReasonList(reasonCodes),
      legal_disclaimer: "PRELIMINARY AUDIT SCHEDULE ONLY \u2014 Requires qualified human accountant/legal review before issuing any external demand. Not legal advice.",
      calculation_hash: sha256(payloadForHash)
    },
    evidence_references: stableReasonList(evidenceRefs),
    reason_codes: stableReasonList(reasonCodes)
  };
}
function resolveContractualIntervals(startIso, endIso, rateMicros, ratePctStr) {
  if (cmpIsoDate(startIso, endIso) > 0) return [];
  const intervals = [];
  let cursor = startIso;
  while (cmpIsoDate(cursor, endIso) <= 0) {
    const year = parseIsoDateStrict(cursor).year;
    const yearEnd = `${year}-12-31`;
    const segEnd = cmpIsoDate(yearEnd, endIso) < 0 ? yearEnd : endIso;
    intervals.push({
      start_date: cursor,
      end_date: segEnd,
      year_basis: yearDayBasis(year),
      rate_record: {
        rate_id: "CONTRACTUAL_FIXED",
        rate_type: "CONTRACTUAL_FIXED",
        annual_percentage: ratePctStr,
        rate_scaled_micros: Number(rateMicros),
        publication_reference: "CONTRACTUAL_CLAUSE_APPROVED"
      }
    });
    if (cmpIsoDate(segEnd, endIso) === 0) break;
    cursor = addUtcDays(segEnd, 1);
  }
  return intervals;
}
function buildLimitationNotice(dueDateIso, cutoffIso, transactionType) {
  const ageDays = diffUtcDays(dueDateIso, cutoffIso);
  if (ageDays < 1095) return null;
  const isUtilityOrDistinto = transactionType === "UTILITIES_SUPPLY";
  return {
    advisory_only: true,
    age_days_since_due_date: ageDays,
    trigger_threshold_days: 1095,
    primary_three_year_risk: isUtilityOrDistinto ? "Art. 1967.4a CC (3 years) governs utility/supply contracts and distinto trafico merchant sales per STS 1514/2025 & STS 756/2026." : "Check whether debtor & creditor operate in distinto trafico (Art. 1967.4a CC 3-year period per STS 756/2026) vs mismo trafico / general B2B services (Art. 1964.2 CC 5-year period per Ley 42/2015).",
    five_year_residual_reference: "Art. 1964.2 Codigo Civil (5 years)",
    foral_and_interruption_note: "Verify regional derecho foral (Catalonia 10y Art. 121-20 CCCat; Navarra 3y) and interruption acts (Art. 1973 CC) prior to write-off or claim.",
    requires_human_legal_review: true
  };
}
function computeSegmentsAndInterest({
  dStart,
  dEnd,
  initialPrincipal,
  postDueEvents,
  rateIntervals,
  useFixed365 = false,
  useArt1173Imputation = false
}) {
  const eventMap = /* @__PURE__ */ new Map();
  for (const ev of postDueEvents) {
    if (cmpIsoDate(ev.date, dStart) < 0 || cmpIsoDate(ev.date, dEnd) > 0) continue;
    if (!eventMap.has(ev.date)) eventMap.set(ev.date, []);
    eventMap.get(ev.date).push(ev);
  }
  const eventDates = Array.from(eventMap.keys()).sort(cmpIsoDate);
  const rateEnds = new Set(rateIntervals.map((ri) => ri.end_date));
  const splitEnds = Array.from(/* @__PURE__ */ new Set([...eventDates, ...Array.from(rateEnds), dEnd])).filter((dt) => cmpIsoDate(dt, dStart) >= 0 && cmpIsoDate(dt, dEnd) <= 0).sort(cmpIsoDate);
  let cursor = dStart;
  let principal = BigInt(initialPrincipal);
  let accruedInterestRational = ZERO_RATIONAL;
  const timeline = [];
  const periods = [];
  let totalRational = ZERO_RATIONAL;
  let segDisplaySum = 0n;
  let segIndex = 1;
  for (const endDate of splitEnds) {
    if (principal <= 0n) break;
    if (cmpIsoDate(cursor, endDate) > 0) continue;
    const rateInterval = rateIntervals.find(
      (ri) => cmpIsoDate(ri.start_date, cursor) <= 0 && cmpIsoDate(endDate, ri.end_date) <= 0
    );
    if (!rateInterval) {
      return { ok: false, error: "ERR_MISSING_OFFICIAL_STATUTORY_RATE_FOR_PERIOD", missingDate: cursor };
    }
    const days = diffUtcDays(cursor, endDate) + 1;
    const yearBasis = useFixed365 ? 365 : rateInterval.year_basis;
    const rateMicros = BigInt(rateInterval.rate_record.rate_scaled_micros);
    const segRat = computeSegmentExactCentsRational({
      principalCents: principal,
      rateScaledMicros: rateMicros,
      days,
      yearBasis
    });
    accruedInterestRational = addRational(accruedInterestRational, segRat);
    totalRational = addRational(totalRational, segRat);
    const segDisp = roundHalfUpToBigInt(segRat);
    segDisplaySum += segDisp;
    const eventsOnEnd = eventMap.get(endDate) || [];
    const eventBasis = eventsOnEnd.length > 0 ? eventsOnEnd.map((e) => e.basisLabel).join("+") : cmpIsoDate(endDate, dEnd) === 0 ? "OUTSTANDING_OR_CUTOFF" : "RATE_OR_YEAR_BOUNDARY";
    timeline.push({
      from: cursor,
      to: endDate,
      principal_cents: principal,
      event_basis: eventBasis
    });
    periods.push({
      segment_index: segIndex++,
      start_date: cursor,
      end_date: endDate,
      days,
      year_basis: yearBasis,
      rate_type: rateInterval.rate_record.rate_type,
      annual_rate_pct: rateInterval.rate_record.annual_percentage,
      rate_publication_ref: rateInterval.rate_record.publication_reference,
      principal_cents: principal,
      exact_rational_fraction: formatRational(segRat),
      exact_eur_6dp: formatEur6dpFromCentsRational(segRat),
      segment_display_cents: segDisp
    });
    if (eventsOnEnd.length > 0) {
      let totalCashAndAdj = 0n;
      let cashPayTotal = 0n;
      let nonCashTotal = 0n;
      for (const e of eventsOnEnd) {
        totalCashAndAdj += e.amount_cents;
        if (e.isCashPayment) cashPayTotal += e.amount_cents;
        else nonCashTotal += e.amount_cents;
      }
      if (useArt1173Imputation && cashPayTotal > 0n) {
        const interestDueCents = roundHalfUpToBigInt(accruedInterestRational);
        const appliedToInterest = cashPayTotal >= interestDueCents ? interestDueCents : cashPayTotal;
        const remainderToPrincipal = cashPayTotal - appliedToInterest + nonCashTotal;
        accruedInterestRational = ZERO_RATIONAL;
        principal = principal > remainderToPrincipal ? principal - remainderToPrincipal : 0n;
      } else {
        principal = principal > totalCashAndAdj ? principal - totalCashAndAdj : 0n;
      }
    }
    if (cmpIsoDate(endDate, dEnd) === 0 || principal <= 0n) break;
    cursor = addUtcDays(endDate, 1);
  }
  const totalInterestCents = roundHalfUpToBigInt(totalRational);
  return {
    ok: true,
    timeline,
    periods,
    totalInterestCents,
    roundingResidualCents: totalInterestCents - segDisplaySum,
    exactTotalFraction: formatRational(totalRational),
    exactTotalEur6dp: formatEur6dpFromCentsRational(totalRational),
    endingPrincipalCents: principal,
    lastActiveDate: periods.length > 0 ? periods[periods.length - 1].end_date : null
  };
}
function evaluateDatasetEntitlements(dataset, rulePack = ES_RULE_PACK) {
  const tEngineStart = Date.now();
  const pack = rulePack || ES_RULE_PACK;
  const cutoffDate = dataset?.calculation_cutoff_date || "2026-12-31";
  const rawInvoices = Array.isArray(dataset?.invoices) ? dataset.invoices : [];
  const rawPayments = Array.isArray(dataset?.payments) ? dataset.payments : [];
  const rawAdjustments = Array.isArray(dataset?.adjustments) ? dataset.adjustments : [];
  if (!dataset || dataset.consent_granted !== true) {
    const blockedResults = rawInvoices.map((inv) => {
      const ck = buildCanonicalInvoiceKey(inv);
      const eid = `ENT-${sha256(`${ck}|${pack.rule_pack_version}`).slice(0, 16)}`;
      return buildResult({
        entitlementId: eid,
        canonicalKey: ck,
        inv,
        pack,
        classification: { financial_state: null, operational_status: "CALCULATION_BLOCKED", error_class_prevented: "FALSE_POSITIVE" },
        dueDate: { date: null, source: "CONSENT_GATE_BLOCKED", derivation: "Explicit user local-processing consent missing or revoked" },
        monetary: emptyMonetary("Explicit local processing consent required prior to evaluation."),
        fixed: emptyFixed("NOT_ELIGIBLE"),
        evidenceRefs: ["CONSENT_REQUIRED"],
        reasonCodes: ["REJ_EXPLICIT_CONSENT_REQUIRED"]
      });
    });
    return {
      rule_pack_version: pack.rule_pack_version,
      calculation_cutoff_date: cutoffDate,
      consent_granted: false,
      invoice_results: blockedResults,
      dedup_stats: { raw_invoices: rawInvoices.length, unique_invoices: blockedResults.length, duplicates_collapsed: 0, duplicate_payments_collapsed: 0 },
      engine_processing_ms: Date.now() - tEngineStart
    };
  }
  const seenInvoices = /* @__PURE__ */ new Map();
  const dedupedInvoices = [];
  let duplicatesCollapsed = 0;
  for (const inv of rawInvoices) {
    const ck = buildCanonicalInvoiceKey(inv);
    if (!seenInvoices.has(ck)) {
      const copy = { ...inv, _canonical_key: ck, _dup_reason_codes: [], _source_files: new Set(inv.source_file_id ? [inv.source_file_id] : []) };
      seenInvoices.set(ck, copy);
      dedupedInvoices.push(copy);
    } else {
      duplicatesCollapsed++;
      const existing = seenInvoices.get(ck);
      if (inv.source_file_id && !existing._source_files.has(inv.source_file_id)) {
        existing._source_files.add(inv.source_file_id);
        existing._dup_reason_codes.push("CROSS_FILE_DEDUP_SINGLE_COUNT");
      } else {
        existing._dup_reason_codes.push("DEDUP_DUPLICATE_INVOICE_SINGLE_ENTITLEMENT");
      }
      if (String(existing.invoice_amount_cents) !== String(inv.invoice_amount_cents)) {
        existing._conflicting_duplicate = true;
      }
    }
  }
  const seenPayments = /* @__PURE__ */ new Map();
  let dupPaymentsCollapsed = 0;
  const dedupedPayments = [];
  for (const pay of rawPayments) {
    const pid = String(pay.payment_event_id || "").trim();
    if (pid && seenPayments.has(pid)) {
      dupPaymentsCollapsed++;
      const first = seenPayments.get(pid);
      if (String(first.payment_amount_cents) !== String(pay.payment_amount_cents)) {
        first._conflicting_payment_dup = true;
      }
      first._dedup_note = "DEDUP_DUPLICATE_PAYMENT_EVENT";
    } else {
      const pCopy = { ...pay };
      if (pid) seenPayments.set(pid, pCopy);
      dedupedPayments.push(pCopy);
    }
  }
  const debtUnitCounts = /* @__PURE__ */ new Map();
  for (const inv of dedupedInvoices) {
    const scopeUnitKey = `${inv.office_id}|${inv.end_client_id}|${inv.debt_unit_ref || inv.invoice_id}`;
    debtUnitCounts.set(scopeUnitKey, (debtUnitCounts.get(scopeUnitKey) || 0) + 1);
  }
  const unallocatedPayments = dedupedPayments.filter(
    (p) => p.allocation_evidence === "UNALLOCATED_AMBIGUOUS" || !String(p.invoice_reference || "").trim()
  );
  const paymentDatasetMissing = dataset.payment_dataset_supplied === false;
  const buildRefIndex = (items) => {
    const byExact = /* @__PURE__ */ new Map();
    const byNorm = /* @__PURE__ */ new Map();
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const entry = { idx, item };
      if (item.invoice_reference !== void 0 && item.invoice_reference !== null) {
        let arr = byExact.get(item.invoice_reference);
        if (!arr) {
          arr = [];
          byExact.set(item.invoice_reference, arr);
        }
        arr.push(entry);
      }
      const normKey = normalizeInvoiceNumber(item.invoice_reference);
      let nArr = byNorm.get(normKey);
      if (!nArr) {
        nArr = [];
        byNorm.set(normKey, nArr);
      }
      nArr.push(entry);
    }
    return { byExact, byNorm };
  };
  const lookupByInvoice = (index, inv) => {
    const exactHits = inv.invoice_id !== void 0 && inv.invoice_id !== null ? index.byExact.get(inv.invoice_id) || [] : [];
    const normHits = index.byNorm.get(normalizeInvoiceNumber(inv.invoice_number)) || [];
    if (exactHits.length === 0) return normHits.map((e) => e.item);
    if (normHits.length === 0) return exactHits.map((e) => e.item);
    const seen = /* @__PURE__ */ new Set();
    const combined = [];
    for (const e of exactHits) {
      if (!seen.has(e.idx)) {
        seen.add(e.idx);
        combined.push(e);
      }
    }
    for (const e of normHits) {
      if (!seen.has(e.idx)) {
        seen.add(e.idx);
        combined.push(e);
      }
    }
    combined.sort((a, b) => a.idx - b.idx);
    return combined.map((e) => e.item);
  };
  const payIndex = buildRefIndex(dedupedPayments);
  const adjIndex = buildRefIndex(rawAdjustments);
  const cutoffCheck = parseIsoDateStrict(cutoffDate);
  const invoiceResults = [];
  for (const inv of dedupedInvoices) {
    const ck = inv._canonical_key;
    const eid = `ENT-${sha256(`${ck}|${pack.rule_pack_version}`).slice(0, 16)}`;
    const dupReasons = [...inv._dup_reason_codes];
    const evidenceRefs = [inv.invoice_id];
    const failStage1 = (reason, errClass = "FALSE_POSITIVE") => buildResult({
      entitlementId: eid,
      canonicalKey: ck,
      inv,
      pack,
      classification: { financial_state: null, operational_status: "INVALID_INPUT", error_class_prevented: errClass },
      dueDate: { date: null, source: "STAGE_1_REJECTED", derivation: reason },
      monetary: emptyMonetary("Rejected at Stage 1 strict validation."),
      fixed: emptyFixed("NOT_ELIGIBLE"),
      evidenceRefs,
      reasonCodes: [reason, ...dupReasons]
    });
    if (inv._conflicting_duplicate) {
      invoiceResults.push(failStage1("REJ_CONFLICTING_DUPLICATE_INVOICE"));
      continue;
    }
    if (inv.raw_amount_string !== void 0 && inv.invoice_amount_cents === null) {
      invoiceResults.push(failStage1("REJ_AMBIGUOUS_DECIMAL_SEPARATOR"));
      continue;
    }
    if (inv.invoice_amount_cents === null || inv.invoice_amount_cents === void 0) {
      const checkAmt = parseStrictMonetaryToCents(inv.raw_amount_string ?? inv.invoice_amount, inv.decimal_profile || "STRICT_ISO_DOT");
      if (!checkAmt.ok) {
        invoiceResults.push(failStage1(checkAmt.error || "REJ_INVALID_MONETARY_AMOUNT"));
        continue;
      }
      inv.invoice_amount_cents = checkAmt.cents;
    }
    const principalGross = BigInt(inv.invoice_amount_cents);
    const taxCents = BigInt(inv.tax_amount_cents || 0);
    const irpfCents = BigInt(inv.irpf_withheld_cents || 0);
    if (principalGross < 0n || taxCents < 0n || irpfCents < 0n) {
      invoiceResults.push(failStage1("REJ_NEGATIVE_INVOICE_AMOUNT"));
      continue;
    }
    if (inv.net_amount_cents !== void 0 && inv.net_amount_cents !== null) {
      if (BigInt(inv.net_amount_cents) + taxCents !== principalGross) {
        invoiceResults.push(failStage1("REJ_NET_PLUS_TAX_MISMATCH"));
        continue;
      }
    }
    const datesToCheck = [
      inv.invoice_issue_date,
      inv.invoice_receipt_date,
      inv.goods_or_service_receipt_date,
      inv.acceptance_date,
      inv.contractual_due_date
    ].filter((x) => x !== null && x !== void 0 && x !== "");
    if (!cutoffCheck.ok || datesToCheck.some((d) => !parseIsoDateStrict(d).ok)) {
      invoiceResults.push(failStage1("REJ_INVALID_CALENDAR_DATE"));
      continue;
    }
    if (String(inv.currency || "").toUpperCase() !== "EUR") {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: null, operational_status: "OUT_OF_SCOPE", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: { date: null, source: "NON_EUR_EXCLUDED", derivation: `Currency ${inv.currency} outside Phase 1 EUR-only lock` },
          monetary: emptyMonetary("Phase 1 restricted strictly to EUR transactions."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          evidenceRefs,
          reasonCodes: ["EXCL_NON_EUR_CURRENCY", ...dupReasons]
        })
      );
      continue;
    }
    const excl = (sourceLabel, reasonCode, legalRef) => buildResult({
      entitlementId: eid,
      canonicalKey: ck,
      inv,
      pack,
      classification: { financial_state: null, operational_status: "OUT_OF_SCOPE", error_class_prevented: "FALSE_POSITIVE" },
      dueDate: { date: null, source: sourceLabel, derivation: reasonCode },
      monetary: emptyMonetary("Out of Phase 1 automated scope under Ley 3/2004 Art. 3."),
      fixed: emptyFixed("NOT_ELIGIBLE"),
      evidenceRefs: [...evidenceRefs, legalRef],
      reasonCodes: [reasonCode, ...dupReasons]
    });
    if (inv.debtor_type === "CONSUMER") {
      invoiceResults.push(excl("NOT_APPLICABLE_OUT_OF_SCOPE", "EXCL_CONSUMER_TRANSACTION_ART_3_2_A", "LS-01"));
      continue;
    }
    if (inv.insolvency_status && inv.insolvency_status !== "NONE") {
      invoiceResults.push(excl("NOT_APPLICABLE_OUT_OF_SCOPE", "EXCL_INSOLVENCY_PROCEEDING_ART_3_2_C", "LS-18"));
      continue;
    }
    if (pack.scope_exclusions.payment_instrument_regimes_excluded.includes(inv.payment_instrument_regime) || inv.payment_instrument_regime && inv.payment_instrument_regime !== "STANDARD_TRANSFER") {
      invoiceResults.push(excl("CAMBIARIO_EXCLUDED", "EXCL_NEGOTIABLE_INSTRUMENT_ART_3_2_B", "LS-17"));
      continue;
    }
    if (inv.debtor_type === "PUBLIC_ADMINISTRATION") {
      invoiceResults.push(excl("PUBLIC_SECTOR_LCSP_EXCLUDED", "EXCL_PUBLIC_SECTOR_OUTSIDE_PHASE_1", "LS-19"));
      continue;
    }
    if (pack.scope_exclusions.transaction_types_special_excluded.includes(inv.transaction_type) || /RETAIL|MINORISTA|AGRIFOOD|AGROALIMENT|INSURANCE|SEGURO/i.test(String(inv.transaction_type || ""))) {
      invoiceResults.push(excl("SPECIAL_STATUTORY_REGIME_EXCLUDED", "EXCL_SPECIAL_STATUTORY_REGIME", "LS-20"));
      continue;
    }
    if (!inv.applicable_law || inv.applicable_law === "UNCERTAIN" || inv.applicable_law === "UNKNOWN") {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: { date: null, source: "UNRESOLVED_GOVERNING_LAW", derivation: "Cross-border or uncertain applicable_law (Rome I)" },
          monetary: emptyMonetary("Unresolved governing law prevents verification."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          evidenceRefs: [...evidenceRefs, "LS-21"],
          reasonCodes: ["REV_UNCERTAIN_CROSS_BORDER_LAW_ROME_I", ...dupReasons]
        })
      );
      continue;
    }
    if (inv.applicable_law !== "ES") {
      invoiceResults.push(excl("FOREIGN_GOVERNING_LAW", "EXCL_FOREIGN_GOVERNING_LAW_ROME_I", "LS-21"));
      continue;
    }
    let dueDateObj = null;
    if (inv.is_periodic_grouped_invoice === true) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: { date: null, source: "PERIODIC_GROUPING_ART_4_4", derivation: "Periodic grouped invoicing requires Art. 4.4 midpoint/15d legal check" },
          monetary: emptyMonetary("Periodic grouped invoice routed to REVIEW_REQUIRED in Phase 1."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          evidenceRefs: [...evidenceRefs, "LS-02"],
          reasonCodes: ["REV_PERIODIC_GROUPED_INVOICE_ART_4_4", ...dupReasons]
        })
      );
      continue;
    }
    if (inv.acceptance_procedure_required === true) {
      if (!inv.acceptance_date) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: "POTENTIAL", operational_status: "INSUFFICIENT_DATA", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: { date: null, source: "MISSING_ACCEPTANCE_EVIDENCE", derivation: "Acceptance procedure applies but acceptance_date is missing" },
            monetary: emptyMonetary("Missing acceptance_date blocks Art. 4.2 due-date determination."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            evidenceRefs: [...evidenceRefs, "LS-04"],
            reasonCodes: ["INSUFF_MISSING_ACCEPTANCE_DATE", ...dupReasons]
          })
        );
        continue;
      }
      if (inv.goods_or_service_receipt_date && diffUtcDays(inv.goods_or_service_receipt_date, inv.acceptance_date) > 30 && !inv.acceptance_extension_cleared) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: { date: null, source: "ACCEPTANCE_GT_30D_REVIEW", derivation: "Acceptance verification duration exceeded 30d without Art. 4.2/Art. 9 clearance" },
            monetary: emptyMonetary("Verification duration > 30 days requires review."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            evidenceRefs: [...evidenceRefs, "LS-04"],
            reasonCodes: ["REV_ACCEPTANCE_VERIFICATION_EXCEEDS_30D", ...dupReasons]
          })
        );
        continue;
      }
      const payDaysAfterAccept = inv.contractual_payment_terms_days || 30;
      if (payDaysAfterAccept > 30 && !inv.acceptance_extension_cleared) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: { date: null, source: "POTENTIALLY_ABUSIVE_GT_60D_TERM", derivation: "Post-acceptance payment term >30d requires review" },
            monetary: emptyMonetary("Post-acceptance period >30 days requires review."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            evidenceRefs: [...evidenceRefs, "LS-04"],
            reasonCodes: ["REV_CONTRACTUAL_TERM_EXCEEDS_60D_CAP_ART_4_3_ART_9", ...dupReasons]
          })
        );
        continue;
      }
      const dDate = addUtcDays(inv.acceptance_date, payDaysAfterAccept);
      dueDateObj = {
        date: dDate,
        source: "STATUTORY_ACCEPTANCE_PROCEDURE",
        derivation: `acceptance_date ${inv.acceptance_date} + ${payDaysAfterAccept}d (Art. 4.2 Ley 3/2004)`
      };
    } else if (inv.contractual_payment_terms_days !== null && inv.contractual_payment_terms_days !== void 0) {
      if (!inv.goods_or_service_receipt_date) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: null, operational_status: "INSUFFICIENT_DATA", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: { date: null, source: "MISSING_DELIVERY_RECEIPT_DATE", derivation: "Contractual terms require goods/service receipt anchor under Art. 4" },
            monetary: emptyMonetary("Missing delivery/service receipt date prevents legal maturity computation."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            evidenceRefs,
            reasonCodes: ["INSUFF_MISSING_DELIVERY_RECEIPT_DATE", ...dupReasons]
          })
        );
        continue;
      }
      const termDays = Number(inv.contractual_payment_terms_days);
      if (termDays > 60) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: { date: null, source: "POTENTIALLY_ABUSIVE_GT_60D_TERM", derivation: `Contractual term ${termDays}d exceeds Art. 4.3 60-day statutory cap` },
            monetary: emptyMonetary("Payment term > 60 calendar days requires review under Arts. 4.3 & 9."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            evidenceRefs: [...evidenceRefs, "LS-02", "LS-04"],
            reasonCodes: ["REV_CONTRACTUAL_TERM_EXCEEDS_60D_CAP_ART_4_3_ART_9", ...dupReasons]
          })
        );
        continue;
      }
      const computedDate = addUtcDays(inv.goods_or_service_receipt_date, termDays);
      if (inv.contractual_due_date && inv.contractual_due_date !== computedDate) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: { date: null, source: "CONTRADICTORY_DUE_DATE_INPUT", derivation: `contractual_due_date ${inv.contractual_due_date} != receipt + ${termDays}d (${computedDate})` },
            monetary: emptyMonetary("Contradictory contractual due date inputs require review."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            evidenceRefs,
            reasonCodes: ["REV_CONTRADICTORY_DUE_DATE", ...dupReasons]
          })
        );
        continue;
      }
      dueDateObj = {
        date: computedDate,
        source: `CONTRACT_VERIFIED_${termDays}D`,
        derivation: `receipt ${inv.goods_or_service_receipt_date} + ${termDays}d (Art. 4.3 Ley 3/2004)`
      };
    } else if (inv.contractual_due_date) {
      if (!inv.goods_or_service_receipt_date) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: null, operational_status: "INSUFFICIENT_DATA", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: { date: null, source: "MISSING_DELIVERY_RECEIPT_DATE", derivation: "Supply receipt date required to verify <=60d compliance" },
            monetary: emptyMonetary("Missing delivery/service receipt date blocks 60d verification."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            evidenceRefs,
            reasonCodes: ["INSUFF_MISSING_DELIVERY_RECEIPT_DATE", ...dupReasons]
          })
        );
        continue;
      }
      const impliedDays = diffUtcDays(inv.goods_or_service_receipt_date, inv.contractual_due_date);
      if (impliedDays > 60) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: { date: null, source: "POTENTIALLY_ABUSIVE_GT_60D_TERM", derivation: `Contractual date is ${impliedDays}d after delivery (>60d Art. 4.3 limit)` },
            monetary: emptyMonetary("Contractual deadline exceeds 60d limit."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            evidenceRefs: [...evidenceRefs, "LS-04"],
            reasonCodes: ["REV_CONTRACTUAL_TERM_EXCEEDS_60D_CAP_ART_4_3_ART_9", ...dupReasons]
          })
        );
        continue;
      }
      dueDateObj = {
        date: inv.contractual_due_date,
        source: `CONTRACT_VERIFIED_${impliedDays}D`,
        derivation: `explicit contractual date ${inv.contractual_due_date} (${impliedDays}d from delivery)`
      };
    } else {
      if (!inv.goods_or_service_receipt_date) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: null, operational_status: "INSUFFICIENT_DATA", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: { date: null, source: "MISSING_DELIVERY_RECEIPT_DATE", derivation: "Missing goods/service receipt date; never falls back to invoice issue date" },
            monetary: emptyMonetary("Missing delivery/service date blocks statutory 30d determination."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            evidenceRefs,
            reasonCodes: ["INSUFF_MISSING_DELIVERY_RECEIPT_DATE", ...dupReasons]
          })
        );
        continue;
      }
      dueDateObj = {
        date: addUtcDays(inv.goods_or_service_receipt_date, 30),
        source: "STATUTORY_DEFAULT_30D",
        derivation: `${inv.goods_or_service_receipt_date} + 30d (Art. 4.1 Ley 3/2004)`
      };
    }
    const dueDate = dueDateObj.date;
    const limitationNotice = buildLimitationNotice(dueDate, cutoffDate, inv.transaction_type);
    if (inv.performance_status === "DEBTOR_NON_RESPONSIBILITY_ESTABLISHED") {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: null, operational_status: "OUT_OF_SCOPE", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary("Debtor established non-responsibility for delay under Arts. 6.b & 8.2."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, "LS-01"],
          reasonCodes: ["EXCL_DEBTOR_NON_RESPONSIBILITY_ART_6_B_ART_8_2", "EXCL_FIXED_COMP_DEBTOR_NON_RESPONSIBILITY_ART_8_2", ...dupReasons]
        })
      );
      continue;
    }
    if (inv.performance_status === "CREDITOR_PERFORMANCE_DISPUTED" || inv.dispute_status && inv.dispute_status !== "NONE") {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary("Disputed creditor performance prevents calculation verification."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, "LS-01"],
          reasonCodes: ["ART_6_CREDITOR_PERFORMANCE_DISPUTED", ...dupReasons]
        })
      );
      continue;
    }
    let holdReasonCodes = [];
    let holdCandidateOnly = false;
    if (inv.performance_status === "CREDITOR_PERFORMANCE_NOT_CONFIRMED") {
      holdCandidateOnly = true;
      holdReasonCodes.push("ART_6_CREDITOR_PERFORMANCE_NOT_CONFIRMED");
    } else if (inv.performance_status === "DEBTOR_NON_RESPONSIBILITY_DISPUTED") {
      holdCandidateOnly = true;
      holdReasonCodes.push("REV_DEBTOR_RESPONSIBILITY_DISPUTED");
    } else if (inv.performance_status !== "CREDITOR_PERFORMANCE_CONFIRMED") {
      holdCandidateOnly = true;
      holdReasonCodes.push("INSUFF_CREDITOR_PERFORMANCE_UNSPECIFIED");
    }
    if (paymentDatasetMissing) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "INSUFFICIENT_DATA", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary("Missing collection/payment dataset blocks unpaid-balance verification."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, "MISSING_PAYMENTS_CSV"],
          reasonCodes: ["INSUFF_MISSING_PAYMENT_DATASET", ...dupReasons]
        })
      );
      continue;
    }
    if (unallocatedPayments.length > 0) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "INSUFFICIENT_DATA", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary("Unallocated payments exist; automatic FIFO matching forbidden."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, ...unallocatedPayments.map((p) => p.payment_event_id)],
          reasonCodes: ["INSUFF_UNALLOCATED_PAYMENT_NO_AUTO_FIFO", ...dupReasons]
        })
      );
      continue;
    }
    const invPayments = lookupByInvoice(payIndex, inv);
    const invAdjustments = lookupByInvoice(adjIndex, inv);
    for (const p of invPayments) {
      evidenceRefs.push(p.payment_event_id);
      if (p._dedup_note) holdReasonCodes.push(p._dedup_note);
    }
    for (const a of invAdjustments) {
      evidenceRefs.push(a.credit_note_id || a.offset_id);
    }
    let paymentStage1Invalid = null;
    for (const p of invPayments) {
      if (p.raw_amount_string !== void 0 && (p.payment_amount_cents === null || p.payment_amount_cents === void 0)) {
        paymentStage1Invalid = "REJ_AMBIGUOUS_DECIMAL_SEPARATOR";
        break;
      }
      if (p.payment_amount_cents === null || p.payment_amount_cents === void 0 || BigInt(p.payment_amount_cents) < 0n) {
        paymentStage1Invalid = "REJ_INVALID_PAYMENT_AMOUNT";
        break;
      }
      if (p._conflicting_payment_dup) {
        paymentStage1Invalid = "REJ_CONFLICTING_DUPLICATE_PAYMENT";
        break;
      }
      const effDate = p.value_date || p.payment_date;
      if (!parseIsoDateStrict(effDate).ok || p.payment_date && !parseIsoDateStrict(p.payment_date).ok) {
        paymentStage1Invalid = "REJ_INVALID_CALENDAR_DATE";
        break;
      }
      if (p.payment_currency && String(p.payment_currency).toUpperCase() !== "EUR") {
        paymentStage1Invalid = "REJ_NON_EUR_PAYMENT";
        break;
      }
    }
    if (paymentStage1Invalid) {
      invoiceResults.push(failStage1(paymentStage1Invalid));
      continue;
    }
    const reversedPayments = invPayments.filter((p) => p.reversal_status && p.reversal_status !== "NONE");
    if (reversedPayments.length > 0) {
      holdCandidateOnly = true;
      holdReasonCodes.push("PAYMENT_REVERSAL_UNEXTINGUISHED_PRINCIPAL", "REV_PAYMENT_REVERSAL_REQUIRES_CONFIRMATION");
    }
    const confirmedPayments = invPayments.filter((p) => !p.reversal_status || p.reversal_status === "NONE");
    if (confirmedPayments.some((p) => inv.invoice_issue_date && cmpIsoDate(p.value_date || p.payment_date, inv.invoice_issue_date) < 0)) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary("Payment date precedes invoice issue date; review advance/misallocation."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ["REV_PAYMENT_BEFORE_INVOICE_ISSUE_DATE", ...dupReasons]
        })
      );
      continue;
    }
    if (irpfCents > 0n) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary("Invoice carries IRPF withholding (DEC-10 blocked pending Tax/Legal sign-off)."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ["REV_IRPF_WITHHOLDING_PRINCIPAL_REVIEW", ...dupReasons]
        })
      );
      continue;
    }
    let nonCashSettlementCents = 0n;
    const confirmedAdjustments = [];
    let exTuncHold = false;
    for (const a of invAdjustments) {
      if (a.credit_note_id) {
        const reason = a.adjustment_reason || "UNKNOWN";
        if (reason === "BILLING_ERROR_CORRECTION" || reason === "UNKNOWN") {
          exTuncHold = true;
          break;
        }
        const amt = BigInt(a.credit_note_amount_cents || 0);
        if (amt < 0n || !parseIsoDateStrict(a.credit_note_date).ok) {
          exTuncHold = true;
          break;
        }
        nonCashSettlementCents += amt;
        confirmedAdjustments.push({
          date: a.credit_note_date,
          amount_cents: amt,
          isCashPayment: false,
          basisLabel: `CREDIT_NOTE_${a.credit_note_id}`
        });
        holdReasonCodes.push("CREDIT_NOTE_EX_NUNC_ADJUSTMENT", "NON_CASH_SEPARATE_FROM_BANK_CASH");
      } else if (a.offset_id) {
        const amt = BigInt(a.offset_amount_cents || 0);
        if (amt < 0n || !parseIsoDateStrict(a.offset_date).ok) {
          exTuncHold = true;
          break;
        }
        nonCashSettlementCents += amt;
        confirmedAdjustments.push({
          date: a.offset_date,
          amount_cents: amt,
          isCashPayment: false,
          basisLabel: `OFFSET_${a.offset_id}`
        });
        holdReasonCodes.push("OFFSET_SET_OFF_CC_1195_1202", "NON_CASH_SEPARATE_FROM_BANK_CASH");
      }
    }
    if (exTuncHold) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary("Billing error correction or unknown credit note reason requires ex tunc review."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ["REV_EX_TUNC_ADJUSTMENT_REVIEW_REQUIRED", ...dupReasons]
        })
      );
      continue;
    }
    const allEvents = [
      ...confirmedPayments.map((p) => ({
        date: p.value_date || p.payment_date,
        amount_cents: BigInt(p.payment_amount_cents),
        isCashPayment: true,
        basisLabel: `BANK_PAYMENT_${p.payment_event_id}`
      })),
      ...confirmedAdjustments
    ].sort((a, b) => cmpIsoDate(a.date, b.date));
    const totalReductions = allEvents.reduce((acc, e) => acc + e.amount_cents, 0n);
    if (totalReductions > principalGross) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary("Allocated payments/adjustments exceed invoice gross principal (overpayment reconciliation needed)."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ["REV_OVERPAYMENT_EXCEEDS_PRINCIPAL", ...dupReasons]
        })
      );
      continue;
    }
    let principalAtDue = principalGross;
    const postDueEvents = [];
    for (const ev of allEvents) {
      if (cmpIsoDate(ev.date, dueDate) <= 0) {
        principalAtDue = principalAtDue > ev.amount_cents ? principalAtDue - ev.amount_cents : 0n;
      } else if (cmpIsoDate(ev.date, cutoffDate) <= 0) {
        postDueEvents.push(ev);
      }
    }
    if (principalAtDue === 0n) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: null, operational_status: "NO_ENTITLEMENT_TIMELY_PAYMENT", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: {
            ...emptyMonetary("Invoice settled on or before legal due date; zero mora."),
            non_cash_settlement_cents: nonCashSettlementCents
          },
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ["TIMELY_PAYMENT_NO_MORA", "FIXED_COMP_INELIGIBLE_NO_MORA", "BT_HONEST_NO_VERIFIED_ENTITLEMENT", ...dupReasons]
        })
      );
      continue;
    }
    if (cmpIsoDate(cutoffDate, dueDate) <= 0) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: null, operational_status: "NO_ENTITLEMENT_NOT_YET_DUE", error_class_prevented: "NONE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary("Cutoff date precedes or equals maturity date."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs,
          reasonCodes: ["NOT_YET_DUE_AT_CUTOFF", ...dupReasons]
        })
      );
      continue;
    }
    const dStart = addUtcDays(dueDate, 1);
    let simPrincipal = principalAtDue;
    let dEnd = cutoffDate;
    for (const ev of postDueEvents) {
      simPrincipal = simPrincipal > ev.amount_cents ? simPrincipal - ev.amount_cents : 0n;
      if (simPrincipal === 0n) {
        dEnd = ev.date;
        break;
      }
    }
    let rateIntervals = null;
    const cStatus = inv.contractual_interest_status || "UNKNOWN";
    if (cStatus === "CONFIRMED_NO_AGREEMENT") {
      const resolved = resolveStatutoryIntervals(dStart, dEnd, pack);
      if (!resolved.ok) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: null, operational_status: "CALCULATION_BLOCKED", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: dueDateObj,
            monetary: emptyMonetary(`Missing verified official BOE statutory rate for date ${resolved.missingDate}`),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            limitationNotice,
            evidenceRefs,
            reasonCodes: [resolved.error, ...dupReasons]
          })
        );
        continue;
      }
      rateIntervals = resolved.intervals;
      holdReasonCodes.push("ART_7_2_STATUTORY_FALLBACK_RATE");
      for (const ri of rateIntervals) evidenceRefs.push(ri.rate_record.publication_reference);
    } else if (cStatus === "APPROVED_CONTRACTUAL_FIXED") {
      const rateParsed = parseRatePctToMicros(inv.contractual_interest_rate_pct);
      if (!rateParsed.ok) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: dueDateObj,
            monetary: emptyMonetary("Unparseable contractual interest rate requires review."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            limitationNotice,
            evidenceRefs,
            reasonCodes: ["REV_INVALID_CONTRACTUAL_RATE", ...dupReasons]
          })
        );
        continue;
      }
      const refStatutory = resolveStatutoryIntervals(dStart, dEnd, pack);
      if (!refStatutory.ok) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: null, operational_status: "CALCULATION_BLOCKED", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: dueDateObj,
            monetary: emptyMonetary(`Missing official BOE benchmark for Art. 9.1 validation at ${refStatutory.missingDate}`),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            limitationNotice,
            evidenceRefs,
            reasonCodes: [refStatutory.error, ...dupReasons]
          })
        );
        continue;
      }
      const maxStatMicros = refStatutory.intervals.reduce(
        (m, ri) => BigInt(ri.rate_record.rate_scaled_micros) > m ? BigInt(ri.rate_record.rate_scaled_micros) : m,
        0n
      );
      if (rateParsed.micros * 100n <= maxStatMicros * 30n) {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: dueDateObj,
            monetary: emptyMonetary("Contractual rate <= 30% of statutory rate is presumptively abusive under Art. 9.1 Ley 3/2004."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            limitationNotice,
            evidenceRefs: [...evidenceRefs, "LS-04"],
            reasonCodes: ["REV_POTENTIALLY_ABUSIVE_INTEREST_CLAUSE_ART_9", ...dupReasons]
          })
        );
        continue;
      }
      if (rateParsed.micros < maxStatMicros && inv.contract_review_status !== "CLEARED_BY_COUNSEL") {
        invoiceResults.push(
          buildResult({
            entitlementId: eid,
            canonicalKey: ck,
            inv,
            pack,
            classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
            dueDate: dueDateObj,
            monetary: emptyMonetary("Sub-statutory contractual rate (<100% statutory) requires explicit CLEARED_BY_COUNSEL approval."),
            fixed: emptyFixed("NOT_ELIGIBLE"),
            limitationNotice,
            evidenceRefs: [...evidenceRefs, "LS-04"],
            reasonCodes: ["REV_SUB_STATUTORY_RATE_REQUIRES_COUNSEL_CLEARANCE", ...dupReasons]
          })
        );
        continue;
      }
      rateIntervals = resolveContractualIntervals(dStart, dEnd, rateParsed.micros, rateParsed.normalized);
      holdReasonCodes.push("ART_7_1_CONTRACTUAL_RATE_PRECEDENCE");
    } else if (cStatus === "POTENTIALLY_ABUSIVE_LOW_RATE") {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary("Potentially abusive low contractual rate flagged under Art. 9.1; engine never auto-voids contract clauses."),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, "LS-04"],
          reasonCodes: ["REV_POTENTIALLY_ABUSIVE_INTEREST_CLAUSE_ART_9", ...dupReasons]
        })
      );
      continue;
    } else {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary(`Contractual interest status '${cStatus}' cannot safely default to statutory rate without confirmation.`),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs: [...evidenceRefs, "LS-01"],
          reasonCodes: ["REV_UNKNOWN_CONTRACTUAL_INTEREST_CLAUSE", ...dupReasons]
        })
      );
      continue;
    }
    const calcPrimary = computeSegmentsAndInterest({
      dStart,
      dEnd,
      initialPrincipal: principalAtDue,
      postDueEvents,
      rateIntervals,
      useFixed365: false,
      useArt1173Imputation: false
    });
    if (!calcPrimary.ok) {
      invoiceResults.push(
        buildResult({
          entitlementId: eid,
          canonicalKey: ck,
          inv,
          pack,
          classification: { financial_state: null, operational_status: "CALCULATION_BLOCKED", error_class_prevented: "FALSE_POSITIVE" },
          dueDate: dueDateObj,
          monetary: emptyMonetary(`Missing verified BOE statutory rate at ${calcPrimary.missingDate}`),
          fixed: emptyFixed("NOT_ELIGIBLE"),
          limitationNotice,
          evidenceRefs,
          reasonCodes: [calcPrimary.error, ...dupReasons]
        })
      );
      continue;
    }
    const hasLeapSegment = calcPrimary.periods.some((p) => p.year_basis === 366);
    const hasPostDueCash = postDueEvents.some((e) => e.isCashPayment && e.amount_cents < principalAtDue);
    let sensitivity = null;
    if (hasLeapSegment || hasPostDueCash) {
      const calc365 = hasLeapSegment ? computeSegmentsAndInterest({ dStart, dEnd, initialPrincipal: principalAtDue, postDueEvents, rateIntervals, useFixed365: true, useArt1173Imputation: false }) : calcPrimary;
      const calc1173 = hasPostDueCash ? computeSegmentsAndInterest({ dStart, dEnd, initialPrincipal: principalAtDue, postDueEvents, rateIntervals, useFixed365: false, useArt1173Imputation: true }) : calcPrimary;
      sensitivity = {
        primary_cents: calcPrimary.totalInterestCents,
        alternative_actual_365_fixed_cents: calc365.ok ? calc365.totalInterestCents : calcPrimary.totalInterestCents,
        delta_365_fixed_cents: calc365.ok ? calc365.totalInterestCents - calcPrimary.totalInterestCents : 0n,
        alternative_art_1173_cents: calc1173.ok ? calc1173.totalInterestCents : calcPrimary.totalInterestCents,
        delta_art_1173_cents: calc1173.ok ? calc1173.totalInterestCents - calcPrimary.totalInterestCents : 0n
      };
    }
    const scopeUnitKey = `${inv.office_id}|${inv.end_client_id}|${inv.debt_unit_ref || inv.invoice_id}`;
    const sharedDebtUnitCount = debtUnitCounts.get(scopeUnitKey) || 1;
    const isSharedDebtUnit = sharedDebtUnitCount > 1;
    if (isSharedDebtUnit) {
      holdCandidateOnly = true;
      holdReasonCodes.push("REV_SHARED_DEBT_UNIT_FIXED_COMP_CHECK");
    } else if (!holdCandidateOnly) {
      holdReasonCodes.push("ART_8_1_FIXED_40_EUR");
    }
    const fixedAmountCents = BigInt(pack.fixed_compensation_art_8.amount_cents);
    const interestVal = calcPrimary.totalInterestCents;
    const verifiedInterestCents = holdCandidateOnly ? 0n : interestVal;
    const potentialInterestCents = holdCandidateOnly ? interestVal : 0n;
    const verifiedFixedCents = holdCandidateOnly ? 0n : fixedAmountCents;
    const potentialFixedCents = holdCandidateOnly ? fixedAmountCents : 0n;
    const entitlementBankRecoveredCents = BigInt(inv.entitlement_bank_cash_recovered_cents || 0);
    const lifecycleStatus = inv.lifecycle_status || (holdCandidateOnly ? "REVIEW_REQUIRED" : "VERIFIED");
    const finalClassification = holdCandidateOnly ? { financial_state: "POTENTIAL", operational_status: "REVIEW_REQUIRED", error_class_prevented: "FALSE_POSITIVE" } : { financial_state: "VERIFIED", operational_status: "ELIGIBLE", error_class_prevented: "NONE" };
    const fixedBasis = isSharedDebtUnit ? "SHARED_DEBT_UNIT_CANDIDATE_HELD" : holdCandidateOnly ? "CANDIDATE_40_EUR_PENDING_CONFIRMATION" : inv._dup_reason_codes.includes("CROSS_FILE_DEDUP_SINGLE_COUNT") ? "CROSS_FILE_DEDUPLICATED" : inv._dup_reason_codes.length > 0 ? "DEDUPLICATED_PER_INVOICE_4000_CENTS" : "PER_OVERDUE_INVOICE_C_585_20";
    invoiceResults.push(
      buildResult({
        entitlementId: eid,
        canonicalKey: ck,
        inv,
        pack,
        classification: finalClassification,
        dueDate: dueDateObj,
        timeline: calcPrimary.timeline,
        periods: calcPrimary.periods,
        monetary: {
          currency: "EUR",
          potential_interest_cents: potentialInterestCents,
          verified_interest_cents: verifiedInterestCents,
          rounding_residual_cents: calcPrimary.roundingResidualCents,
          total_potential_entitlement_cents: potentialInterestCents + potentialFixedCents,
          total_verified_entitlement_cents: verifiedInterestCents + verifiedFixedCents,
          bank_cash_recovered_cents: entitlementBankRecoveredCents,
          non_cash_settlement_cents: nonCashSettlementCents,
          exact_total_fraction: calcPrimary.exactTotalFraction,
          exact_total_eur_6dp: calcPrimary.exactTotalEur6dp,
          note_on_blocking_conventions: "Provisional exact-rational oracle under Phase 0 recommended DEC-* conventions; locked only after Legal Counsel & Owner sign-off."
        },
        fixed: {
          currency: "EUR",
          potential_fixed_compensation_cents: potentialFixedCents,
          verified_fixed_compensation_cents: verifiedFixedCents,
          counting_unit_basis: fixedBasis
        },
        limitationNotice,
        conventionSensitivity: sensitivity,
        evidenceRefs,
        reasonCodes: [...holdReasonCodes, ...dupReasons],
        lifecycleStatus
      })
    );
  }
  return {
    rule_pack_version: pack.rule_pack_version,
    calculation_cutoff_date: cutoffDate,
    consent_granted: true,
    invoice_results: invoiceResults,
    dedup_stats: {
      raw_invoices: rawInvoices.length,
      unique_invoices: dedupedInvoices.length,
      duplicates_collapsed: duplicatesCollapsed,
      duplicate_payments_collapsed: dupPaymentsCollapsed
    },
    engine_processing_ms: Date.now() - tEngineStart
  };
}

// src/entitlement/office-aggregator.js
init_buffer_shim();
var OFFICE_ANNUAL_THRESHOLD_CENTS = 50000n;
function aggregateOfficePortfolio(engineOutput, options = {}) {
  const results = Array.isArray(engineOutput?.invoice_results) ? engineOutput.invoice_results : [];
  const obsWindow = options.observation_window || { start: "2026-01-01", end: "2026-12-31", complete_12m: true };
  const complete12m = Boolean(obsWindow.complete_12m);
  const windowDays = obsWindow.start && obsWindow.end ? Math.max(1, diffUtcDays(obsWindow.start, obsWindow.end) + 1) : 365;
  const proposedSubscriptionCents = options.proposed_annual_subscription_cents !== void 0 && options.proposed_annual_subscription_cents !== null ? BigInt(options.proposed_annual_subscription_cents) : null;
  const byOffice = /* @__PURE__ */ new Map();
  for (const r of results) {
    const offId = r.office_id || "OFF-UNKNOWN";
    if (!byOffice.has(offId)) {
      byOffice.set(offId, {
        office_id: offId,
        clients: /* @__PURE__ */ new Map(),
        verified_interest_cents: 0n,
        verified_fixed_compensation_cents: 0n,
        verified_entitlement_cents: 0n,
        potential_entitlement_cents: 0n,
        convention_dependent_delta_cents: 0n,
        submitted_claim_cents: 0n,
        acknowledged_debt_cents: 0n,
        bank_confirmed_recovered_cash_cents: 0n,
        non_cash_settlement_cents: 0n,
        waived_for_relationship_cents: 0n,
        disputed_rejected_cents: 0n,
        counts: {
          total_unique_invoices: 0,
          verified: 0,
          potential_review_or_insufficient: 0,
          out_of_scope: 0,
          blocked: 0,
          invalid_input: 0,
          timely_or_not_due: 0,
          limitation_advisory_flagged: 0
        }
      });
    }
    const off = byOffice.get(offId);
    const cliId = r.end_client_id || "CLI-UNKNOWN";
    if (!off.clients.has(cliId)) {
      off.clients.set(cliId, {
        end_client_id: cliId,
        invoice_count: 0,
        verified_interest_cents: 0n,
        verified_fixed_compensation_cents: 0n,
        verified_entitlement_cents: 0n,
        potential_entitlement_cents: 0n,
        bank_confirmed_recovered_cash_cents: 0n,
        non_cash_settlement_cents: 0n
      });
    }
    const cli = off.clients.get(cliId);
    const mv = r.monetary_values;
    const fc = r.fixed_compensation;
    const st = r.classification.financial_state;
    const op = r.classification.operational_status;
    off.counts.total_unique_invoices++;
    cli.invoice_count++;
    if (st === "VERIFIED") off.counts.verified++;
    else if (st === "POTENTIAL") off.counts.potential_review_or_insufficient++;
    else if (op === "OUT_OF_SCOPE") off.counts.out_of_scope++;
    else if (op === "CALCULATION_BLOCKED") off.counts.blocked++;
    else if (op === "INVALID_INPUT") off.counts.invalid_input++;
    else off.counts.timely_or_not_due++;
    if (r.limitation_notice) off.counts.limitation_advisory_flagged++;
    off.verified_interest_cents += mv.verified_interest_cents;
    off.verified_fixed_compensation_cents += fc.verified_fixed_compensation_cents;
    off.verified_entitlement_cents += mv.total_verified_entitlement_cents;
    off.potential_entitlement_cents += mv.total_potential_entitlement_cents;
    off.bank_confirmed_recovered_cash_cents += mv.bank_cash_recovered_cents;
    off.non_cash_settlement_cents += mv.non_cash_settlement_cents;
    if (r.convention_sensitivity) {
      const d365 = r.convention_sensitivity.delta_365_fixed_cents || 0n;
      const d1173 = r.convention_sensitivity.delta_art_1173_cents || 0n;
      const absMax = (d365 < 0n ? -d365 : d365) + (d1173 < 0n ? -d1173 : d1173);
      off.convention_dependent_delta_cents += absMax;
    }
    const totalEnt = mv.total_verified_entitlement_cents + mv.total_potential_entitlement_cents;
    if (r.lifecycle_status === "SUBMITTED_CLAIM") off.submitted_claim_cents += totalEnt;
    else if (r.lifecycle_status === "ACKNOWLEDGED_DEBT") off.acknowledged_debt_cents += totalEnt;
    else if (r.lifecycle_status === "WAIVED_FOR_RELATIONSHIP") off.waived_for_relationship_cents += totalEnt;
    else if (r.lifecycle_status === "DISPUTED_REJECTED") off.disputed_rejected_cents += totalEnt;
    cli.verified_interest_cents += mv.verified_interest_cents;
    cli.verified_fixed_compensation_cents += fc.verified_fixed_compensation_cents;
    cli.verified_entitlement_cents += mv.total_verified_entitlement_cents;
    cli.potential_entitlement_cents += mv.total_potential_entitlement_cents;
    cli.bank_confirmed_recovered_cash_cents += mv.bank_cash_recovered_cents;
    cli.non_cash_settlement_cents += mv.non_cash_settlement_cents;
  }
  const offices = [];
  for (const off of byOffice.values()) {
    const clientSubtotals = {};
    let reconciledSum = 0n;
    const clientList = [];
    for (const cli of off.clients.values()) {
      clientSubtotals[cli.end_client_id] = cli.verified_entitlement_cents;
      reconciledSum += cli.verified_entitlement_cents;
      clientList.push(cli);
    }
    const observedAnnualVerifiedCents = complete12m ? off.verified_entitlement_cents : null;
    const annualizedEstimateCents = !complete12m ? off.verified_entitlement_cents * 365n / BigInt(windowDays) : off.verified_entitlement_cents;
    const thresholdMet = complete12m ? off.verified_entitlement_cents >= OFFICE_ANNUAL_THRESHOLD_CENTS : false;
    const timing = options.timing_breakdown || null;
    const measuredTimeSavings = timing ? {
      file_preparation_ms: Number(timing.file_preparation_ms || 0),
      file_selection_load_ms: Number(timing.file_selection_load_ms || 0),
      data_mapping_ms: Number(timing.data_mapping_ms || 0),
      engine_processing_ms: Number(timing.engine_processing_ms ?? engineOutput?.engine_processing_ms ?? 0),
      human_review_ms: Number(timing.human_review_ms || 0),
      claim_dossier_prep_ms: Number(timing.claim_dossier_prep_ms || 0),
      END_TO_END_TIME_TO_REVIEW_READY_ENTITLEMENT_MS: Number(timing.file_preparation_ms || 0) + Number(timing.file_selection_load_ms || 0) + Number(timing.data_mapping_ms || 0) + Number(timing.engine_processing_ms ?? engineOutput?.engine_processing_ms ?? 0) + Number(timing.human_review_ms || 0) + Number(timing.claim_dossier_prep_ms || 0),
      target_threshold_ms: 24e4,
      target_classification: "UNVERIFIED_PERFORMANCE_TARGET_TO_MEASURE"
    } : {
      engine_processing_ms: Number(engineOutput?.engine_processing_ms || 0),
      target_threshold_ms: 24e4,
      target_classification: "UNVERIFIED_PERFORMANCE_TARGET_TO_MEASURE"
    };
    offices.push({
      office_id: off.office_id,
      observation_window: { ...obsWindow, complete_12m: complete12m, days: windowDays },
      end_client_count: off.clients.size,
      clients: clientList,
      client_subtotals_cents: clientSubtotals,
      reconciliation_ok: reconciledSum === off.verified_entitlement_cents,
      verified_interest_cents: off.verified_interest_cents,
      verified_fixed_compensation_cents: off.verified_fixed_compensation_cents,
      verified_entitlement_cents: off.verified_entitlement_cents,
      observed_partial_period_verified_cents: complete12m ? null : off.verified_entitlement_cents,
      observed_annual_verified_cents: observedAnnualVerifiedCents,
      annualized_estimate_cents: complete12m ? null : annualizedEstimateCents,
      annualized_estimate_label: complete12m ? null : "ESTIMATE_ONLY_DO_NOT_TREAT_AS_VERIFIED_ANNUAL",
      threshold_500_eur_cents: OFFICE_ANNUAL_THRESHOLD_CENTS,
      threshold_500_eur_evaluated: complete12m,
      threshold_500_eur_met: thresholdMet,
      potential_entitlement_cents: off.potential_entitlement_cents,
      convention_dependent_delta_cents: off.convention_dependent_delta_cents,
      submitted_claim_cents: off.submitted_claim_cents,
      acknowledged_debt_cents: off.acknowledged_debt_cents,
      bank_confirmed_recovered_cash_cents: off.bank_confirmed_recovered_cash_cents,
      non_cash_settlement_cents: off.non_cash_settlement_cents,
      waived_for_relationship_cents: off.waived_for_relationship_cents,
      disputed_rejected_cents: off.disputed_rejected_cents,
      measured_time_savings: measuredTimeSavings,
      proposed_annual_subscription_cents: proposedSubscriptionCents,
      coverage_ratio_string: proposedSubscriptionCents && proposedSubscriptionCents > 0n ? `${(Number(off.verified_entitlement_cents) / Number(proposedSubscriptionCents)).toFixed(2)}x` : null,
      counts: off.counts
    });
  }
  return {
    cross_office_merge_forbidden: true,
    offices_by_id: Object.fromEntries(offices.map((o) => [o.office_id, o])),
    offices
  };
}

// src/entitlement/dossier.js
init_buffer_shim();

// src/entitlement/csv-intake.js
init_buffer_shim();

// src/loop/ledger.js
init_buffer_shim();
var LEDGER_MAX_ROWS = 2e4;
function splitLine(line, d) {
  const out = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"' && cur === "") q = true;
    else if (c === d) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
function readDelimited(text, delimiter = null) {
  text = String(text ?? "").replace(/^\uFEFF/, "");
  const all = text.split(/\r?\n/), isBlank = (l) => !l.trim();
  let lo = 0, hi = all.length;
  while (lo < hi && isBlank(all[lo])) lo++;
  while (hi > lo && isBlank(all[hi - 1])) hi--;
  const lines = all.slice(lo, hi);
  if (lines.length < 2) return { ok: false, error: "The file has no header and data rows." };
  const count = (c) => splitLine(lines[0], c).length;
  const d = delimiter ?? ["	", ";", ","].map((c) => [c, count(c)]).sort((a, b) => b[1] - a[1] || "	;,".indexOf(a[0]) - "	;,".indexOf(b[0]))[0][0];
  const head = splitLine(lines[0], d);
  if (head.length < 2) return { ok: false, error: "The file does not look like a table with columns." };
  const body = lines.slice(1), kept = body.slice(0, LEDGER_MAX_ROWS);
  let blankLines = 0, raggedRows = 0;
  const rows = [];
  kept.forEach((l, i) => {
    if (isBlank(l)) {
      blankLines++;
      return;
    }
    const cells = splitLine(l, d);
    if (cells.length !== head.length) raggedRows++;
    rows.push({ row: lo + i + 2, cells });
  });
  return { ok: true, delimiter: d, head, rows, truncated: body.length > LEDGER_MAX_ROWS, blankLines, raggedRows };
}

// src/entitlement/csv-intake.js
var FORMULA_PREFIX = /^[=+\-@\t\r]/;
function neutralizeCsvCell(value) {
  const s = value === null || value === void 0 ? "" : String(value);
  if (!s) return "";
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) {
    return "'" + s;
  }
  return s;
}
function detectFormulaInjection(value) {
  if (typeof value !== "string") return false;
  const s = value.trim();
  if (!s) return false;
  return FORMULA_PREFIX.test(s) && !/^-\d+(?:[.,]\d+)?$/.test(s);
}
var DEFAULT_INVOICE_ALIASES = {
  office_id: ["office_id", "despacho_id", "gestoria_id"],
  end_client_id: ["end_client_id", "cliente_id", "client_id", "empresa_id"],
  invoice_id: ["invoice_id", "id_factura"],
  invoice_number: ["invoice_number", "numero_factura", "num_factura", "factura"],
  invoice_issue_date: ["invoice_issue_date", "fecha_emision", "fecha_factura"],
  invoice_receipt_date: ["invoice_receipt_date", "fecha_recepcion_factura"],
  goods_or_service_receipt_date: ["goods_or_service_receipt_date", "fecha_entrega", "fecha_prestacion_servicio", "delivery_date"],
  acceptance_date: ["acceptance_date", "fecha_aceptacion"],
  acceptance_procedure_required: ["acceptance_procedure_required", "requiere_aceptacion"],
  contractual_due_date: ["contractual_due_date", "fecha_vencimiento_pactada", "vencimiento"],
  contractual_payment_terms_days: ["contractual_payment_terms_days", "plazo_pago_dias"],
  due_date_source: ["due_date_source", "origen_vencimiento"],
  creditor_id: ["creditor_id", "acreedor_id"],
  debtor_id: ["debtor_id", "deudor_id", "cliente_final_id"],
  debtor_type: ["debtor_type", "tipo_deudor"],
  transaction_type: ["transaction_type", "tipo_operacion"],
  creditor_country: ["creditor_country", "pais_acreedor"],
  debtor_country: ["debtor_country", "pais_deudor"],
  applicable_law: ["applicable_law", "ley_aplicable"],
  currency: ["currency", "moneda", "divisa"],
  invoice_amount: ["invoice_amount", "importe_total", "total_factura", "amount"],
  invoice_amount_cents: ["invoice_amount_cents"],
  tax_amount: ["tax_amount", "iva", "importe_iva"],
  tax_amount_cents: ["tax_amount_cents"],
  irpf_withheld: ["irpf_withheld", "retencion_irpf"],
  irpf_withheld_cents: ["irpf_withheld_cents"],
  contractual_interest_status: ["contractual_interest_status", "estado_interes_contractual"],
  contractual_interest_rate_pct: ["contractual_interest_rate_pct", "interes_contractual_pct"],
  contract_review_status: ["contract_review_status"],
  is_periodic_grouped_invoice: ["is_periodic_grouped_invoice", "factura_recapitulativa"],
  payment_instrument_regime: ["payment_instrument_regime", "instrumento_pago"],
  performance_status: ["performance_status", "estado_cumplimiento_acreedor"],
  dispute_status: ["dispute_status", "estado_disputa"],
  insolvency_status: ["insolvency_status", "estado_concursal"],
  debt_unit_ref: ["debt_unit_ref", "unidad_deuda_ref"]
};
var DEFAULT_PAYMENT_ALIASES = {
  payment_event_id: ["payment_event_id", "cobro_id", "movimiento_id"],
  invoice_reference: ["invoice_reference", "invoice_id", "numero_factura", "referencia_factura", "factura"],
  payment_amount: ["payment_amount", "importe_cobro", "importe"],
  payment_amount_cents: ["payment_amount_cents"],
  payment_date: ["payment_date", "fecha_cobro", "fecha_pago"],
  value_date: ["value_date", "fecha_valor", "fecha_valor_banco"],
  payment_currency: ["payment_currency", "moneda", "currency"],
  allocation_evidence: ["allocation_evidence", "evidencia_imputacion"],
  payment_source_reference: ["payment_source_reference", "referencia_bancaria"],
  reversal_status: ["reversal_status", "estado_devolucion"]
};
function resolveHeaderIndex(headers, aliases, explicitMap = {}) {
  const lower = headers.map((h) => String(h || "").trim().toLowerCase());
  const out = {};
  for (const [canonical, list] of Object.entries(aliases)) {
    const custom = explicitMap[canonical];
    if (custom !== void 0 && custom !== null) {
      const idx = lower.indexOf(String(custom).trim().toLowerCase());
      if (idx !== -1) {
        out[canonical] = idx;
        continue;
      }
    }
    for (const candidate of list) {
      const idx = lower.indexOf(candidate.toLowerCase());
      if (idx !== -1) {
        out[canonical] = idx;
        break;
      }
    }
  }
  return out;
}
function parseBool(v, fallback = false) {
  if (v === void 0 || v === null || v === "") return fallback;
  const s = String(v).trim().toLowerCase();
  if (["true", "1", "yes", "si", "s\xED"].includes(s)) return true;
  if (["false", "0", "no"].includes(s)) return false;
  return fallback;
}
function normalizeDateCell(raw) {
  if (!raw || !String(raw).trim()) return null;
  const s = String(raw).trim();
  const iso = parseIsoDateStrict(s);
  if (iso.ok) return iso.iso;
  const es = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (es) {
    const cand = `${es[3]}-${es[2]}-${es[1]}`;
    const check = parseIsoDateStrict(cand);
    if (check.ok) return check.iso;
  }
  return s;
}
function parseTable(text) {
  const cleaned = String(text ?? "").replace(/^\uFEFF/, "");
  const all = cleaned.split(/\r?\n/);
  const isBlank = (l) => !l.trim();
  let lo = 0;
  let hi = all.length;
  while (lo < hi && isBlank(all[lo])) lo++;
  while (hi > lo && isBlank(all[hi - 1])) hi--;
  const lines = all.slice(lo, hi);
  if (lines.length === 0) return { headers: [], rows: [], errors: [] };
  if (lines.length === 1) {
    const d = ["	", ";", ","].map((c) => [c, splitLine(lines[0], c).length]).sort((a, b) => b[1] - a[1])[0][0];
    return { headers: splitLine(lines[0], d), rows: [], errors: [] };
  }
  const r = readDelimited(cleaned);
  if (!r.ok) return { headers: [], rows: [], errors: [r.error] };
  const errors = [];
  if (r.raggedRows > 0) errors.push(`RAGGED_ROWS:${r.raggedRows}`);
  if (r.truncated) errors.push("TRUNCATED_MAX_ROWS");
  return { headers: r.head, rows: r.rows.map((x) => x.cells), errors };
}
function detectCsvMappingSuggestions(headers) {
  return {
    invoiceMapping: resolveHeaderIndex(headers, DEFAULT_INVOICE_ALIASES),
    paymentMapping: resolveHeaderIndex(headers, DEFAULT_PAYMENT_ALIASES)
  };
}
function parseAndMapEntitlementCsv({
  invoicesCsvText = "",
  paymentsCsvText = "",
  adjustmentsCsvText = "",
  options = {}
}) {
  const tStart = Date.now();
  const decimalProfile = options.decimalProfile || "STRICT_ISO_DOT";
  const officeIdDefault = options.office_id || "OFF-LOCAL-01";
  const officeCountryDefault = options.office_physical_country || "ES";
  const endClientDefault = options.end_client_id || "CLI-LOCAL-01";
  const cutoffDate = options.calculation_cutoff_date || "2026-12-31";
  const parsedInv = invoicesCsvText && String(invoicesCsvText).trim() ? parseTable(invoicesCsvText) : { headers: [], rows: [], errors: [] };
  const tMapStart = Date.now();
  const invIdx = resolveHeaderIndex(parsedInv.headers, DEFAULT_INVOICE_ALIASES, options.invoiceColumnMap);
  const formulaWarnings = [];
  const val = (row, idxMap, key) => {
    const i = idxMap[key];
    return i === void 0 ? void 0 : row[i];
  };
  const invoices = parsedInv.rows.map((row, rowIndex) => {
    row.forEach((cell, colIdx) => {
      if (detectFormulaInjection(cell)) {
        formulaWarnings.push({ source: "INVOICES", row: rowIndex + 2, column: parsedInv.headers[colIdx] || colIdx, neutralized: neutralizeCsvCell(cell) });
      }
    });
    const invId = val(row, invIdx, "invoice_id") || val(row, invIdx, "invoice_number") || `ROW-${rowIndex + 1}`;
    const rawCents = val(row, invIdx, "invoice_amount_cents");
    const rawAmt = val(row, invIdx, "invoice_amount");
    let parsedAmt = { ok: false, cents: null };
    if (rawCents !== void 0 && rawCents !== "") {
      parsedAmt = /^-?\d+$/.test(String(rawCents).trim()) ? { ok: true, cents: BigInt(String(rawCents).trim()) } : { ok: false, error: "REJ_AMBIGUOUS_DECIMAL_SEPARATOR" };
    } else if (rawAmt !== void 0) {
      parsedAmt = parseStrictMonetaryToCents(rawAmt, decimalProfile);
    }
    const rawTaxCents = val(row, invIdx, "tax_amount_cents");
    const rawTax = val(row, invIdx, "tax_amount");
    const parsedTax = rawTaxCents ? /^-?\d+$/.test(String(rawTaxCents).trim()) ? { ok: true, cents: BigInt(String(rawTaxCents).trim()) } : { ok: false } : rawTax !== void 0 && rawTax !== "" ? parseStrictMonetaryToCents(rawTax, decimalProfile) : { ok: true, cents: 0n };
    const rawIrpfCents = val(row, invIdx, "irpf_withheld_cents");
    const rawIrpf = val(row, invIdx, "irpf_withheld");
    const parsedIrpf = rawIrpfCents ? /^-?\d+$/.test(String(rawIrpfCents).trim()) ? { ok: true, cents: BigInt(String(rawIrpfCents).trim()) } : { ok: false } : rawIrpf !== void 0 && rawIrpf !== "" ? parseStrictMonetaryToCents(rawIrpf, decimalProfile) : { ok: true, cents: 0n };
    const contractRateRaw = val(row, invIdx, "contractual_interest_rate_pct");
    const contractRateParsed = contractRateRaw ? parseRatePctToMicros(contractRateRaw) : null;
    const rawTermsDays = val(row, invIdx, "contractual_payment_terms_days");
    return {
      office_id: val(row, invIdx, "office_id") || officeIdDefault,
      end_client_id: val(row, invIdx, "end_client_id") || endClientDefault,
      invoice_id: String(invId).trim(),
      invoice_number: String(val(row, invIdx, "invoice_number") || invId).trim(),
      invoice_issue_date: normalizeDateCell(val(row, invIdx, "invoice_issue_date")),
      invoice_receipt_date: normalizeDateCell(val(row, invIdx, "invoice_receipt_date")),
      goods_or_service_receipt_date: normalizeDateCell(val(row, invIdx, "goods_or_service_receipt_date")),
      acceptance_procedure_required: parseBool(val(row, invIdx, "acceptance_procedure_required"), false),
      acceptance_date: normalizeDateCell(val(row, invIdx, "acceptance_date")),
      contractual_due_date: normalizeDateCell(val(row, invIdx, "contractual_due_date")),
      contractual_payment_terms_days: rawTermsDays ? Number(rawTermsDays) : null,
      due_date_source: val(row, invIdx, "due_date_source") || "NONE",
      creditor_id: val(row, invIdx, "creditor_id") || val(row, invIdx, "end_client_id") || endClientDefault,
      debtor_id: val(row, invIdx, "debtor_id") || "DEB-UNKNOWN",
      debtor_type: val(row, invIdx, "debtor_type") || "PRIVATE_B2B",
      transaction_type: val(row, invIdx, "transaction_type") || "GOODS_DELIVERY",
      creditor_country: (val(row, invIdx, "creditor_country") || "ES").trim().toUpperCase(),
      debtor_country: (val(row, invIdx, "debtor_country") || "ES").trim().toUpperCase(),
      applicable_law: (val(row, invIdx, "applicable_law") || "UNCERTAIN").trim().toUpperCase(),
      currency: (val(row, invIdx, "currency") || "EUR").trim().toUpperCase(),
      invoice_amount_cents: parsedAmt.ok ? parsedAmt.cents : null,
      raw_amount_string: rawAmt !== void 0 ? String(rawAmt) : void 0,
      tax_amount_cents: parsedTax.ok ? parsedTax.cents : 0n,
      irpf_withheld_cents: parsedIrpf.ok ? parsedIrpf.cents : 0n,
      contractual_interest_status: val(row, invIdx, "contractual_interest_status") || "UNKNOWN",
      contractual_interest_rate_pct: contractRateParsed?.ok ? String(contractRateRaw).trim() : null,
      contract_review_status: val(row, invIdx, "contract_review_status") || "NONE",
      is_periodic_grouped_invoice: parseBool(val(row, invIdx, "is_periodic_grouped_invoice"), false),
      payment_instrument_regime: val(row, invIdx, "payment_instrument_regime") || "STANDARD_TRANSFER",
      performance_status: val(row, invIdx, "performance_status") || "CREDITOR_PERFORMANCE_NOT_CONFIRMED",
      dispute_status: val(row, invIdx, "dispute_status") || "NONE",
      insolvency_status: val(row, invIdx, "insolvency_status") || "NONE",
      debt_unit_ref: val(row, invIdx, "debt_unit_ref") || String(invId).trim(),
      source_file_id: options.invoicesSourceName || "UPLOADED_INVOICES.csv"
    };
  });
  const paymentSupplied = typeof paymentsCsvText === "string" && paymentsCsvText.trim().length > 0;
  const parsedPay = paymentSupplied ? parseTable(paymentsCsvText) : { headers: [], rows: [], errors: [] };
  const payIdx = resolveHeaderIndex(parsedPay.headers, DEFAULT_PAYMENT_ALIASES, options.paymentColumnMap);
  const payments = parsedPay.rows.map((row, rowIndex) => {
    row.forEach((cell, colIdx) => {
      if (detectFormulaInjection(cell)) {
        formulaWarnings.push({ source: "PAYMENTS", row: rowIndex + 2, column: parsedPay.headers[colIdx] || colIdx, neutralized: neutralizeCsvCell(cell) });
      }
    });
    const rawCents = val(row, payIdx, "payment_amount_cents");
    const rawAmt = val(row, payIdx, "payment_amount");
    const parsedAmt = rawCents ? /^-?\d+$/.test(String(rawCents).trim()) ? { ok: true, cents: BigInt(String(rawCents).trim()) } : { ok: false } : rawAmt !== void 0 ? parseStrictMonetaryToCents(rawAmt, decimalProfile) : { ok: false };
    const payDate = normalizeDateCell(val(row, payIdx, "payment_date"));
    const valDate = normalizeDateCell(val(row, payIdx, "value_date")) || payDate;
    return {
      payment_event_id: val(row, payIdx, "payment_event_id") || `PAY-ROW-${rowIndex + 1}`,
      invoice_reference: String(val(row, payIdx, "invoice_reference") || "").trim(),
      payment_amount_cents: parsedAmt.ok ? parsedAmt.cents : null,
      raw_amount_string: rawAmt !== void 0 ? String(rawAmt) : void 0,
      payment_date: payDate || valDate,
      value_date: valDate,
      payment_currency: (val(row, payIdx, "payment_currency") || "EUR").trim().toUpperCase(),
      allocation_evidence: val(row, payIdx, "allocation_evidence") || (val(row, payIdx, "invoice_reference") ? "EXPLICIT_INVOICE_REF" : "UNALLOCATED_AMBIGUOUS"),
      payment_source_reference: val(row, payIdx, "payment_source_reference") || `CSV_PAY_${rowIndex + 1}`,
      reversal_status: val(row, payIdx, "reversal_status") || "NONE"
    };
  });
  const adjustments = [];
  const adjErrors = [];
  if (adjustmentsCsvText && String(adjustmentsCsvText).trim()) {
    const parsedAdj = parseTable(adjustmentsCsvText);
    adjErrors.push(...parsedAdj.errors);
    const headersLower = parsedAdj.headers.map((h) => String(h).trim().toLowerCase());
    const idx = (name) => headersLower.indexOf(name);
    for (let r = 0; r < parsedAdj.rows.length; r++) {
      const row = parsedAdj.rows[r];
      row.forEach((cell, colIdx) => {
        if (detectFormulaInjection(cell)) {
          formulaWarnings.push({ source: "ADJUSTMENTS", row: r + 2, column: parsedAdj.headers[colIdx] || colIdx, neutralized: neutralizeCsvCell(cell) });
        }
      });
      const invRef = row[idx("invoice_reference")] || "";
      const rawCents = row[idx("adjustment_amount_cents")] || row[idx("credit_note_amount_cents")] || row[idx("offset_amount_cents")];
      const rawAmt = row[idx("adjustment_amount")] || row[idx("credit_note_amount")] || row[idx("offset_amount")] || "0";
      const parsedAmt = rawCents && /^-?\d+$/.test(String(rawCents).trim()) ? { ok: true, cents: BigInt(String(rawCents).trim()) } : parseStrictMonetaryToCents(rawAmt, decimalProfile);
      const adjDate = normalizeDateCell(row[idx("adjustment_date")] || row[idx("credit_note_date")] || row[idx("offset_date")]);
      const kind = (row[idx("adjustment_kind")] || "CREDIT_NOTE").trim().toUpperCase();
      if (kind === "OFFSET") {
        adjustments.push({
          offset_id: row[idx("adjustment_id")] || `OFF-${r + 1}`,
          invoice_reference: invRef,
          offset_amount_cents: parsedAmt.ok ? parsedAmt.cents : 0n,
          offset_date: adjDate,
          adjustment_source_reference: row[idx("adjustment_source_reference")] || `ADJ-ROW-${r + 1}`
        });
      } else {
        adjustments.push({
          credit_note_id: row[idx("adjustment_id")] || `CN-${r + 1}`,
          invoice_reference: invRef,
          credit_note_amount_cents: parsedAmt.ok ? parsedAmt.cents : 0n,
          credit_note_date: adjDate,
          adjustment_reason: row[idx("adjustment_reason")] || "UNKNOWN",
          adjustment_source_reference: row[idx("adjustment_source_reference")] || `ADJ-ROW-${r + 1}`
        });
      }
    }
  }
  const tEnd = Date.now();
  const digest = sha256(`${invoicesCsvText}|${paymentsCsvText}|${adjustmentsCsvText}`);
  return {
    dataset: {
      office_id: officeIdDefault,
      office_physical_country: officeCountryDefault,
      end_client_id: endClientDefault,
      calculation_cutoff_date: cutoffDate,
      consent_granted: Boolean(options.consent_granted),
      registration_required: false,
      observation_window: options.observation_window || { start: "2026-01-01", end: "2026-12-31", complete_12m: Boolean(options.complete_12m) },
      payment_dataset_supplied: paymentSupplied,
      invoices,
      payments,
      adjustments,
      contract_terms: []
    },
    intake_telemetry: {
      file_selection_load_ms: tMapStart - tStart,
      data_mapping_ms: tEnd - tMapStart,
      input_sha256: digest,
      invoices_detected_columns: invIdx,
      payments_detected_columns: payIdx,
      formula_injection_neutralized_count: formulaWarnings.length,
      formula_warnings: formulaWarnings,
      csv_parse_errors: [...parsedInv.errors, ...parsedPay.errors, ...adjErrors]
    }
  };
}

// src/entitlement/dossier.js
var encoder = new TextEncoder();
var CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();
function crc32Bytes(bytes) {
  let c = 4294967295;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ c >>> 8;
  }
  return (c ^ 4294967295) >>> 0;
}
function makePureZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = typeof file.data === "string" ? encoder.encode(file.data) : new Uint8Array(file.data);
    const crc = crc32Bytes(dataBytes);
    const size = dataBytes.length;
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 67324752, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 2048, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 21537, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);
    localParts.push(lfh, dataBytes);
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 33639248, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 2048, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 21537, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);
    centralParts.push(cdh);
    offset += lfh.length + dataBytes.length;
  }
  let centralSize = 0;
  for (const c of centralParts) centralSize += c.length;
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 101010256, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);
  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const c of centralParts) {
    out.set(c, pos);
    pos += c.length;
  }
  out.set(eocd, pos);
  return out;
}
function pdfEscape(str) {
  return String(str || "").replace(/[^\x20-\x7e]/g, " ").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}
function buildClaimDossierPdfBytes({ officeSummary, results, cutoffDate, rulePackVersion }) {
  const lines = [
    "INVOICEGUARD PHASE 1 - SPANISH LATE-PAYMENT ENTITLEMENT AUDIT DOSSIER",
    "NOTICE: PRELIMINARY AUDIT SCHEDULE REQUIRING HUMAN PROFESSIONAL REVIEW.",
    "NOT AUTONOMOUS LEGAL ADVICE. BLOCKING CONVENTIONS DEC-01..DEC-11 APPLY.",
    `Office ID: ${officeSummary.office_id} | Rule Pack: ${rulePackVersion} | Cutoff: ${cutoffDate}`,
    `Clients: ${officeSummary.end_client_count} | Complete 12m Window: ${officeSummary.observation_window.complete_12m}`,
    `Verified Interest: EUR ${formatCentsToEur(officeSummary.verified_interest_cents)} | Verified Art.8 Fixed: EUR ${formatCentsToEur(officeSummary.verified_fixed_compensation_cents)}`,
    `Total Verified Entitlement: EUR ${formatCentsToEur(officeSummary.verified_entitlement_cents)} | Threshold EUR 500 Met: ${officeSummary.threshold_500_eur_met}`,
    `Potential / Review Exposure: EUR ${formatCentsToEur(officeSummary.potential_entitlement_cents)} (NEVER mixed with Verified)`,
    `Bank-Confirmed Recovered Cash: EUR ${formatCentsToEur(officeSummary.bank_confirmed_recovered_cash_cents)} | Non-Cash Settlement: EUR ${formatCentsToEur(officeSummary.non_cash_settlement_cents)}`,
    "--------------------------------------------------------------------------------"
  ];
  for (const r of results.slice(0, 45)) {
    const vTot = formatCentsToEur(r.monetary_values.total_verified_entitlement_cents);
    const pTot = formatCentsToEur(r.monetary_values.total_potential_entitlement_cents);
    lines.push(
      `${r.invoice_id} | ${r.classification.financial_state || "NULL"}/${r.classification.operational_status} | Due:${r.due_date.date || "-"} | Ver:EUR ${vTot} | Pot:EUR ${pTot} | ${r.reason_codes[0] || ""}`
    );
  }
  if (results.length > 45) {
    lines.push(`... (${results.length - 45} additional rows included in schedule.csv and manifest.json)`);
  }
  const pagesLines = [];
  for (let i = 0; i < lines.length; i += 50) pagesLines.push(lines.slice(i, i + 50));
  const objects = [];
  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push("");
  objects.push("3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n");
  const pageIds = [];
  for (const pl of pagesLines) {
    const streamCmds = ["BT", "/F1 9 Tf", "40 760 Td", "13 TL"];
    pl.forEach((ln, idx) => {
      streamCmds.push(idx === 0 ? `(${pdfEscape(ln)}) Tj` : `T* (${pdfEscape(ln)}) Tj`);
    });
    streamCmds.push("ET");
    const streamStr = streamCmds.join("\n") + "\n";
    const contentId = objects.length + 1;
    const pageId = contentId + 1;
    objects.push(`${contentId} 0 obj
<< /Length ${encoder.encode(streamStr).length} >>
stream
${streamStr}endstream
endobj
`);
    objects.push(`${pageId} 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>
endobj
`);
    pageIds.push(`${pageId} 0 R`);
  }
  objects[1] = `2 0 obj
<< /Type /Pages /Kids [${pageIds.join(" ")}] /Count ${pageIds.length} >>
endobj
`;
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }
  const xrefPos = encoder.encode(pdf).length;
  pdf += `xref
0 ${objects.length + 1}
0000000000 65535 f 
`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n 
`;
  }
  pdf += `trailer
<< /Size ${objects.length + 1} /Root 1 0 R >>
startxref
${xrefPos}
%%EOF
`;
  return encoder.encode(pdf);
}
function serializeBigIntJson(value) {
  return JSON.stringify(
    value,
    (_k, v) => typeof v === "bigint" ? v.toString() : v,
    2
  );
}
function buildClaimDossierPackage({ engineOutput, officeAggregation, options = {} }) {
  const tStart = Date.now();
  if (options.humanReviewConfirmed !== true) {
    throw new Error("HUMAN_REVIEW_CONFIRMATION_REQUIRED: Review and confirm preliminary findings before generating external Claim Dossier.");
  }
  const officeId = options.office_id || officeAggregation.offices[0]?.office_id || "OFF-LOCAL-01";
  const officeSummary = officeAggregation.offices_by_id[officeId];
  if (!officeSummary) {
    throw new Error(`OFFICE_NOT_FOUND:${officeId}`);
  }
  const officeResults = engineOutput.invoice_results.filter((r) => r.office_id === officeId);
  const csvHeader = [
    "entitlement_id",
    "office_id",
    "end_client_id",
    "invoice_id",
    "invoice_number",
    "financial_state",
    "operational_status",
    "due_date",
    "due_date_source",
    "verified_interest_eur",
    "verified_fixed_40_eur",
    "verified_total_eur",
    "potential_interest_eur",
    "potential_fixed_40_eur",
    "potential_total_eur",
    "bank_cash_recovered_eur",
    "non_cash_settlement_eur",
    "exact_interest_6dp",
    "reason_codes",
    "limitation_flag",
    "calculation_hash"
  ];
  const csvRows = officeResults.map((r) => [
    r.entitlement_id,
    r.office_id,
    r.end_client_id,
    r.invoice_id,
    r.invoice_number,
    r.classification.financial_state || "NULL",
    r.classification.operational_status,
    r.due_date.date || "",
    r.due_date.source || "",
    formatCentsToEur(r.monetary_values.verified_interest_cents),
    formatCentsToEur(r.fixed_compensation.verified_fixed_compensation_cents),
    formatCentsToEur(r.monetary_values.total_verified_entitlement_cents),
    formatCentsToEur(r.monetary_values.potential_interest_cents),
    formatCentsToEur(r.fixed_compensation.potential_fixed_compensation_cents),
    formatCentsToEur(r.monetary_values.total_potential_entitlement_cents),
    formatCentsToEur(r.monetary_values.bank_cash_recovered_cents),
    formatCentsToEur(r.monetary_values.non_cash_settlement_cents),
    r.monetary_values.exact_total_eur_6dp,
    r.reason_codes.join(";"),
    r.limitation_notice ? "GT_1095D_ADVISORY" : "NONE",
    r.evidence_record.calculation_hash
  ].map(neutralizeCsvCell).map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","));
  const scheduleCsv = [csvHeader.join(","), ...csvRows].join("\n") + "\n";
  const manifestObj = {
    schema_version: "1.1.0",
    human_review_confirmed: true,
    legal_disclaimer: "PRELIMINARY AUDIT SCHEDULE \u2014 Requires qualified human accountant/legal review before issuing any external demand. Not autonomous legal advice.",
    rule_pack_version: engineOutput.rule_pack_version,
    calculation_cutoff_date: engineOutput.calculation_cutoff_date,
    office_summary: officeSummary,
    entitlements: officeResults
  };
  const manifestJson = serializeBigIntJson(manifestObj) + "\n";
  const manifestSha256 = sha256(manifestJson);
  const pdfBytes = buildClaimDossierPdfBytes({
    officeSummary,
    results: officeResults,
    cutoffDate: engineOutput.calculation_cutoff_date,
    rulePackVersion: engineOutput.rule_pack_version
  });
  const zipBytes = makePureZip([
    { name: "manifest.json", data: manifestJson },
    { name: "schedule.csv", data: scheduleCsv },
    { name: "claim_dossier.pdf", data: pdfBytes }
  ]);
  return {
    office_id: officeId,
    manifest_json: manifestJson,
    manifest_sha256: manifestSha256,
    schedule_csv: scheduleCsv,
    pdf_bytes: pdfBytes,
    zip_bytes: zipBytes,
    claim_dossier_prep_ms: Date.now() - tStart
  };
}

// web/entitlement-entry.js
var SAMPLE_INVOICES_CSV = [
  "office_id,end_client_id,invoice_id,invoice_number,invoice_issue_date,invoice_receipt_date,goods_or_service_receipt_date,debtor_id,debtor_type,transaction_type,applicable_law,currency,invoice_amount_cents,tax_amount_cents,performance_status,contractual_interest_status,due_date_source,debt_unit_ref",
  "OFF-DEMO-01,CLI-DEMO-A,S-001,DEMO-2026-001,2026-03-02,2026-03-02,2026-03-02,DEB-DEMO-1,PRIVATE_B2B,GOODS_DELIVERY,ES,EUR,1210000,210000,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-001",
  "OFF-DEMO-01,CLI-DEMO-A,S-002,DEMO-2026-002,2026-04-15,2026-04-15,2026-04-15,DEB-DEMO-2,PRIVATE_B2B,SERVICES,ES,EUR,484000,84000,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-002",
  "OFF-DEMO-01,CLI-DEMO-B,S-003,DEMO-2026-003,2026-02-10,2026-02-10,2026-02-10,DEB-DEMO-3,PRIVATE_B2B,GOODS_DELIVERY,ES,EUR,2420000,420000,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-003",
  "OFF-DEMO-01,CLI-DEMO-B,S-004,DEMO-2026-004,2026-05-05,2026-05-05,2026-05-05,DEB-DEMO-4,CONSUMER,GOODS_DELIVERY,ES,EUR,60500,10500,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-004",
  "OFF-DEMO-01,CLI-DEMO-C,S-005,DEMO-2026-005,2026-06-01,2026-06-01,2026-06-01,DEB-DEMO-5,PRIVATE_B2B,SERVICES,ES,EUR,363000,63000,CREDITOR_PERFORMANCE_NOT_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-005",
  "OFF-DEMO-01,CLI-DEMO-C,S-006,DEMO-2026-006,2026-07-01,2026-07-01,2026-07-01,DEB-DEMO-6,PRIVATE_B2B,GOODS_DELIVERY,ES,EUR,968000,168000,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-006"
].join("\n") + "\n";
var SAMPLE_PAYMENTS_CSV = [
  "payment_event_id,invoice_reference,payment_amount_cents,payment_date,value_date,payment_currency,allocation_evidence,payment_source_reference",
  "PAY-D-001,S-001,1210000,2026-06-15,2026-06-15,EUR,EXPLICIT_INVOICE_REF,DEMO-BANK-001",
  "PAY-D-002,S-002,484000,2026-05-10,2026-05-10,EUR,EXPLICIT_INVOICE_REF,DEMO-BANK-002",
  "PAY-D-003,S-003,1000000,2026-05-11,2026-05-11,EUR,EXPLICIT_INVOICE_REF,DEMO-BANK-003",
  "PAY-D-004,S-003,1420000,2026-09-01,2026-09-01,EUR,EXPLICIT_INVOICE_REF,DEMO-BANK-004",
  "PAY-D-006,S-006,968000,2026-10-20,2026-10-20,EUR,EXPLICIT_INVOICE_REF,DEMO-BANK-006"
].join("\n") + "\n";
export {
  ES_RULE_PACK,
  OFFICE_ANNUAL_THRESHOLD_CENTS,
  SAMPLE_INVOICES_CSV,
  SAMPLE_PAYMENTS_CSV,
  aggregateOfficePortfolio,
  buildCanonicalInvoiceKey,
  buildClaimDossierPackage,
  detectCsvMappingSuggestions,
  detectFormulaInjection,
  evaluateDatasetEntitlements,
  formatCentsToEur,
  neutralizeCsvCell,
  parseAndMapEntitlementCsv,
  validateRulePack
};
