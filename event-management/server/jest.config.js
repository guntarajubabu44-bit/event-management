module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.js'],
  globalSetup: '<rootDir>/tests/helpers/globalSetup.js',
  globalTeardown: '<rootDir>/tests/helpers/globalTeardown.js',
  transform: {
    '^.+\\.(js|mjs)$': ['babel-jest', { plugins: ['@babel/plugin-transform-modules-commonjs'] }],
  },
  moduleNameMapper: {
    '^#binary-trie$': '<rootDir>/tests/helpers/binaryTrieShim.js',
    '^#zlib$': '<rootDir>/tests/helpers/zlibShim.js',
  },
  transformIgnorePatterns: [
    'node_modules[\\\\/](?!(fontkit|restructure|brotli|dfa|linebreak|png-js|unicode-properties|unicode-trie)[\\\\/])',
  ],
  testTimeout: 30000,
  verbose: false,
}
