# ruflo-source-patch — local install / publish
#
# The default registry (npm config get registry) is the local Verdaccio. Override the
# registry for any target with:  make publish-local REGISTRY=http://localhost:4873

REGISTRY ?= $(shell npm config get registry)
PKG      := $(shell node -e "console.log(require('./package.json').name)")
VERSION  := $(shell node -e "console.log(require('./package.json').version)")
REF      ?= HEAD
HOST     ?=
PREFIX   ?=
NODE     ?=
OUT      ?=
RELEASE_ARGS = --ref "$(REF)" $(if $(HOST),--host "$(HOST)") $(if $(PREFIX),--prefix "$(PREFIX)") $(if $(NODE),--node "$(NODE)") $(if $(OUT),--out "$(OUT)")

.PHONY: help release install uninstall test codex install-global link unlink pack publish-local unpublish-local whoami

# One command: global-install the package, then `all install` — every patch target (the three
# CLI ones AND the ruflo-adr plugin ones), and the monitor that keeps them applied.
#
# `all` is the SINGLE source of truth for the target set: the Makefile used to hand-list seven
# `ruflo-source-patch <t> install` lines, which drifted from the CLI's own list. Now both the clone
# path (`make install`) and the npx path (`npx … all install`) run the exact same code, and a test
# pins `all` to PATCH_TARGETS + the plugin set so they cannot diverge again.
install: install-global
	ruflo-source-patch all install
	@echo ""
	@echo "done — all patch targets applied + monitor scheduled. Verify: ruflo-source-patch monitor check"

# The inverse. `all uninstall` reverts every patch target and brings the monitor down (the last patch
# target removed also drops the SessionStart hook); then uninstall the global package.
uninstall:
	-ruflo-source-patch all uninstall
	npm uninstall -g $(PKG) 2>/dev/null || true
	@echo "done — patches reverted, hook + monitor removed, package uninstalled"


help:
	@echo "ruflo-source-patch  $(PKG)@$(VERSION)"
	@echo "  registry: $(REGISTRY)"
	@echo ""
	@echo "  make install          global-install + apply ALL patch targets (CLI + ruflo-adr)"
	@echo "                        + adr-reindex + schedule monitor"
	@echo "  make uninstall        revert everything and remove the package"
	@echo "  make codex            focused Ruflo and Codex development checks"
	@echo "  make test             full regression for the integrated candidate"
	@echo "  make release          pack committed REF, install and verify the framework"
	@echo "                        remote: HOST=user@host PREFIX=/prefix NODE=/native/node"
	@echo "  make install-global   same committed-artifact release on this host"
	@echo "  make link             npm link (symlink into the global prefix, dev)"
	@echo "  make unlink           undo make link"
	@echo "  make pack             pack committed REF only; no installation"
	@echo "  make publish-local    publish this version to \$$REGISTRY"
	@echo "  make unpublish-local  remove this version from \$$REGISTRY"
	@echo "  make whoami           who am I on \$$REGISTRY"

codex:
	bash scripts/run-tests.sh --codex

test:
	npm test

# One reusable path, never the dirty working tree or a second npm pack.
# Framework publication does not reapply targets or change the monitor schedule.
release:
	node scripts/release.mjs $(RELEASE_ARGS)

install-global:
	node scripts/release.mjs --ref "$(REF)" $(if $(PREFIX),--prefix "$(PREFIX)") $(if $(OUT),--out "$(OUT)")

# Dev install: symlink the working tree into the global prefix. `ruflo-source-patch`
# then runs live source with no reinstall between edits.
link:
	npm link

unlink:
	npm unlink -g $(PKG) 2>/dev/null || true

pack:
	node scripts/release.mjs --pack-only --ref "$(REF)" $(if $(OUT),--out "$(OUT)")

# Publish to the local Verdaccio. --registry keeps it OFF npmjs.org even if the default
# ever changes. Fails loudly if this exact version is already published (bump first).
publish-local:
	npm publish --registry $(REGISTRY)
	@echo "published $(PKG)@$(VERSION) -> $(REGISTRY)"

unpublish-local:
	npm unpublish $(PKG)@$(VERSION) --registry $(REGISTRY) --force

whoami:
	@npm whoami --registry $(REGISTRY) 2>&1 | grep -vE 'warn|python' || true
