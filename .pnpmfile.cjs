// These tools call the JS compiler API removed in TypeScript 7.
// Give each its own compatible runtime while all workspace tsc commands use 7.
module.exports = {
  hooks: {
    readPackage(pkg) {
      const legacy = pkg.name?.startsWith('@typescript-eslint/') ||
        ['typescript-eslint', 'ts-api-utils', '@nestjs/swagger'].includes(pkg.name);
      if (legacy && pkg.peerDependencies?.typescript) {
        delete pkg.peerDependencies.typescript;
        if (pkg.peerDependenciesMeta) delete pkg.peerDependenciesMeta.typescript;
        pkg.dependencies = { ...pkg.dependencies, typescript: '6.0.3' };
      }
      return pkg;
    },
  },
};
