const config = {
  extends: ["@commitlint/config-conventional"],
  // The defaults also skip fixup!, any "Revert ..." text and bare versions, which release nothing.
  defaultIgnores: false,
  ignores: [
    (message) => /^Revert ".+"( \(#\d+\))?(\r?\n|$)/.test(message),
    // Git's and GitHub's message for merging main into a PR branch.
    (message) => /^Merge (remote-tracking )?branch '(origin\/)?main'( of \S+)? into \S+(\r?\n|$)/.test(message),
  ],
  rules: {
    "subject-case": [0],
    "body-max-line-length": [0],
    "footer-max-line-length": [0],
    "header-max-length": [1, "always", 100],
  },
};

export default config;
