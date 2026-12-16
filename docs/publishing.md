# Publish Forma CAD updates

The public repository is [GeniusDevam/forma-cad](https://github.com/GeniusDevam/forma-cad). Use the existing remote for updates. Confirm the account, inspect local edits and compare history before pushing. Keep local designs, credentials, caches and generated output out of Git.

```sh
gh api user --jq .login
git remote -v
git fetch origin main
git status --short --branch
git log --oneline --left-right origin/main...HEAD
npm ci
npm test
npm run portable
npm run test:browser
```

Stage reviewed paths explicitly. Inspect `git diff --cached` and run `git diff --cached --check`. After committing, use a normal push for authorized updates to main. If the remote has advanced, review those changes before proceeding.

```sh
git push origin main
git rev-parse HEAD
gh api repos/GeniusDevam/forma-cad/commits/main --jq .sha
gh run list --branch main
```

Compare both hashes and check the workflow for that commit. The verification workflow tests the repository and builds the offline edition. Hosting an MCP endpoint or publishing a downloadable release is a separate operation.

## Original repository creation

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
