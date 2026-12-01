const path = require('path');
const pkg = require('../package.json');

// The example uses the library from the folder above rather than from
// node_modules, so autolinking and codegen are pointed at it here to build its
// iOS views into the app.
module.exports = {
  dependencies: {
    [pkg.name]: {
      root: path.join(__dirname, '..'),
    },
  },
};
