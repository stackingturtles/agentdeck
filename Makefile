BIN := node_modules/.bin

.DEFAULT_GOAL := help
.PHONY: help build test lint static-analysis format format-check dependency-audit \
	quality-crap-test quality-crap quality-crap-report

help: ## List the targets
	@awk -F ':.*## ' '/^[a-z-]+:.*## /{printf "%-22s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

build: ## Compile src/ to dist/
	rm -rf dist
	$(BIN)/tsc -p tsconfig.build.json

test: ## Run the unit tests (no deck, no Rex)
	$(BIN)/vitest run

lint: ## Run ESLint with type-aware rules
	$(BIN)/eslint . --max-warnings 0

static-analysis: ## Type-check everything, then look for unused files, exports and dependencies
	$(BIN)/tsc --noEmit
	$(BIN)/knip

format: ## Rewrite files with Prettier (edits source)
	$(BIN)/prettier --write .

format-check: ## Check formatting without editing
	$(BIN)/prettier --check .

dependency-audit: ## Check all dependencies for known vulnerabilities (uses the network, changes nothing)
	npm audit

quality-crap-test: ## Test the CRAP tooling itself
	$(BIN)/vitest run --config tools/crap/vitest.config.ts

quality-crap: ## Measure CRAP for every function in src/ [OUTPUT=reports/<new-directory>]
	$(if $(BASELINE),$(error BASELINE is not supported: every function must score below 30, with no ratchet))
	node tools/crap/cli.ts collect $(if $(OUTPUT),"$(OUTPUT)")

quality-crap-report: ## Rebuild the reports of an existing run, without running tests (RUN=<directory>)
	$(if $(BASELINE),$(error BASELINE is not supported: every function must score below 30, with no ratchet))
	$(if $(RUN),,$(error RUN=<directory> is required))
	node tools/crap/cli.ts report "$(RUN)"
