// Stands in for node:test inside the Workers runtime: collects the tests; tests.js runs them.
export const tests = [];
export default (name, fn) => void tests.push({ name, fn });
