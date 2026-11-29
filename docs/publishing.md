# Publish the prepared checkout on GitHub

The transferable project ZIP contains a Git repository on main, its complete source, and a tested offline edition. Extract the ZIP and open a terminal in the forma-cad folder. Git and the GitHub CLI are required for these commands. Use the maintainer's account with permission to create public repositories.

Check the active GitHub identity and working tree:

```sh
gh api user --jq .login
git status --short --branch
```

For the intended repository, the account should be GeniusDevam. Create the new public repository, push the prepared main branch, and apply its discovery topics:

```sh
gh repo create GeniusDevam/forma-cad --public --source . --remote origin --push --description "Parametric browser CAD for people and AI agents. Edit solid models with MCP and JSON, work offline, and export STL."
gh api --method PUT repos/GeniusDevam/forma-cad/topics --input .github/topics.json --silent
```

Check the result:

```sh
gh api repos/GeniusDevam/forma-cad --jq '{html_url, visibility, default_branch, topics}'
git ls-remote origin refs/heads/main
git rev-parse HEAD
```

The visibility should be public and the two commit hashes should match. Future contributors can clone the published repository with the following command:

```sh
git clone https://github.com/GeniusDevam/forma-cad.git
```

The project license is included in the prepared commit. GitHub may label it as a custom license. The README documents the paid commercial-use requirement and attribution.
