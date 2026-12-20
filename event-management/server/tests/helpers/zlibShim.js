const zlib = require('zlib')

exports.inflateSync = zlib.inflateRawSync
exports.deflateSync = zlib.deflateRawSync
