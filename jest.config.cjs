module.exports = {
  testEnvironment: 'node',
  roots: [
    '<rootDir>/apps/web',
    '<rootDir>/apps/api',
    '<rootDir>/apps/worker',
    '<rootDir>/packages',
  ],
  testMatch: ['**/*.test.ts'],
  transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.test.json' }] },
  moduleFileExtensions: ['ts', 'tsx', 'js'],
};
