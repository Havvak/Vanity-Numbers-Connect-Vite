/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests', '<rootDir>/lambda'],
  testMatch: ['**/*.test.ts'],
  collectCoverageFrom: ['lambda/**/*.ts', '!lambda/**/*.d.ts'],
  clearMocks: true,
  transform: {
    '^.+\\.txt$': '<rootDir>/tests/txt-transform.js',
    '^.+\\.tsx?$': ['ts-jest', {}],
  },
};