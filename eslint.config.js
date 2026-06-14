const expo = require("eslint-config-expo/flat");

module.exports = [
  ...expo,
  {
    rules: {
      "react-hooks/refs": "warn",
      "react/no-unescaped-entities": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/preserve-manual-memoization": "warn"
    }
  }
];
