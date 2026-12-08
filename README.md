# SF2e Mechanic Exocortex

Automation for the Starfinder Second Edition mechanic's exocortex (Tech Core) in Foundry VTT v14. Starts with the turret.

See [the module README](sf2e-mechanic-exocortex/README.md) for how it works.

## Development

- `sf2e-mechanic-exocortex/`: the module itself.
  - `scripts/logic.mjs`: rules data and math.
  - `scripts/render.mjs`: the turret panel's HTML.
  - `scripts/main.mjs`: the Foundry code.
- `test/harness.html`: the rules checks and a preview of the turret panel. Serve the repository with `test/serve.ps1 -Port 8768` and open `http://localhost:8768/`.
- `build.ps1`: builds `dist/module.zip` and `dist/module.json` for a release. Bump `version` and `download` in `module.json` first.
