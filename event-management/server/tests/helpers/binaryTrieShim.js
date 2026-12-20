const fs = require('fs')

const triePath = require.resolve('unicode-properties/data.trie')

exports.getBinaryTrie = function getBinaryTrie() {
  return fs.readFileSync(triePath)
}
