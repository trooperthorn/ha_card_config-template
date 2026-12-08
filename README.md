# Config Template Card

📝 Templatable Configuration Card

<!-- ha-marketplace:exclude-start -->
[![GitHub Release][releases-shield]][releases]
[![License][license-shield]](LICENSE.md)
[![hacs_badge](https://img.shields.io/badge/HACS-Custom-orange.svg?style=for-the-badge)](https://github.com/hacs/integration)
<!-- ha-marketplace:exclude-end -->

![Project Maintenance][maintenance-shield]
[![GitHub Activity][commits-shield]][commits]

[![Discord][discord-shield]][discord]
[![Community Forum][forum-shield]][forum]

This card is for [Lovelace](https://www.home-assistant.io/lovelace) on [Home Assistant](https://www.home-assistant.io/) that allows you to use pretty much any valid Javascript on the hass object in your configuration

## About this fork

This repository is a maintained fork of [iantrich/config-template-card](https://github.com/iantrich/config-template-card). It was started in September 2026 from upstream's Lit 3 rebuild (2.0.0-b2), when the fixes for the card disappearing after a late card-helpers load (upstream #201), for templates embedded in longer strings (#190), for multi-statement `${ }` blocks and templated `entities` lists (#191, #192), and for the wrapped card filling its grid or stack cell (#158) were still open upstream. Upstream closed all of those as fixed in its 2.0.0 release and has since shipped up to 2.4.0, so they no longer set the fork apart. The reasoning behind each fork change is in [docs/README.md](docs/README.md).

Compared on 2026-12-07 with upstream `master` at 2.4.0, the fork is 10 commits ahead and 52 behind.

What the fork does that upstream 2.4.0 does not:

- It keeps the wrapped card, row or element when a watched entity changes but the kind, the evaluated configuration and the card helpers are the same, and pushes each `hass` update into that element in place. Upstream builds a new element on every render, so a wrapped card is torn down and rebuilt whenever a watched entity changes, even when none of its templated values did.
- It loads the card helpers once for every card on the page through one shared loader, and a failed load is not cached, so the next `setConfig` tries again. Upstream starts a separate wait-and-load for each card on every `setConfig`, which in the dashboard editor means one per edit.
- It removes host `style` properties (the picture-elements positioning) that an earlier render set and the current configuration no longer has. Upstream only ever sets them, so a property removed from the configuration stays on the card until the card is recreated.
- A named variable whose name cannot be a JavaScript parameter, such as `class`, is not bound as a bare name; the card logs a warning and the value stays readable as `vars['class']`. In upstream such a name stops every template on the card from evaluating.
- It commits `dist/config-template-card.js` and CI fails when that file differs from a fresh build, so HACS can install from the git tree; `hacs.json` declares the tested Home Assistant floor; versions are CalVer; and each release carries the bundle's SHA-256 next to it.

What upstream 2.4.0 has that the fork does not yet have:

- A failing template is logged and replaced (by `<error>` inside a longer string, or `null` for a whole value), so the rest of the card keeps rendering. In the fork, a template that throws aborts that render.
- A nested `custom:config-template-card` evaluates its own templates with its own variables. The fork evaluates them in the outer card with the outer card's variables, so an inner template that uses the inner card's own variables fails.
- `getCardSize` measures the inner card before the first render, so a masonry view places the card correctly (upstream #45).
- A `$! ` prefix that passes a value through without templating.
- `config` and `output` template variables, `staticVariables` evaluated once per configuration, and async templates and variables (`await` and Promises).
- `config_template_card_vars` on a view, and `config_template_card_entities` on the dashboard or a view, watched by every card there. Upstream finds the current view from the URL, not from the private frontend field the fork declined to read.
- `*` wildcards in `entities` (upstream #95).
- The special watched entities `_resize` and `_energy_collection_key` (or another `_energy` collection), which re-evaluate the card on window resize and when the energy date selection changes.
- A bundle lowered to ES2017 for older WebViews, and README recipes, including translated states and attributes (upstream #102).

## Minimum Home Assistant version

The fork is built and tested against Home Assistant 2026.9. `hacs.json` states that floor. Older releases are not tested; the card uses only `window.loadCardHelpers`, so it may work on them, but that is unverified.

<!-- ha-marketplace:exclude-start -->
## Installation

On Home Assistant 2026.11 and later, install the card from the Marketplace, which replaces HACS:

[![Open your Home Assistant instance and open a repository in the Marketplace.](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=trooperthorn&repository=ha_card_config-template&category=plugin)

On Home Assistant versions before 2026.11, add `https://github.com/trooperthorn/ha_card_config-template` to HACS as a custom repository of type Dashboard, then download it. If the upstream card is already installed, remove it first so both do not register `config-template-card`. HACS serves the file at `/hacsfiles/ha_card_config-template/config-template-card.js`. Without HACS, copy `dist/config-template-card.js` to `<config>/www/` and register it as a module resource.
<!-- ha-marketplace:exclude-end -->

## Options

| Name      | Type   | Requirement  | Description                                                                                                      |
| --------- | ------ | ------------ | ---------------------------------------------------------------------------------------------------------------- |
| type      | string | **Required** | `custom:config-template-card`                                                                                    |
| entities  | list   | **Required** | List of entity strings that should be watched for updates. Templates can be used here                            |
| variables | list   | **Optional** | List of variables, which can be templates, that can be used in your `config` and indexed using `vars` or by name |
| card      | object | **Optional** | Card configuration. (A card, row, or element configuaration must be provided)                                    |
| row       | object | **Optional** | Row configuration. (A card, row, or element configuaration must be provided)                                     |
| element   | object | **Optional** | Element configuration. (A card, row, or element configuaration must be provided)                                 |
| style     | object | **Optional** | Style configuration.                                                                                             |

### Available variables for templating

| Variable    | Description                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `this.hass` | The [hass](https://developers.home-assistant.io/docs/frontend/data/) object                                                                                                                                                                                                                                                                                                                           |
| `states`    | The [states](https://developers.home-assistant.io/docs/frontend/data/#hassstates) object                                                                                                                                                                                                                                                                                                              |
| `user`      | The [user](https://developers.home-assistant.io/docs/frontend/data/#hassuser) object                                                                                                                                                                                                                                                                                                                  |
| `vars`      | Defined by `variables` configuration and accessible in your templates to help clean them up. If `variables` in the configuration is a yaml list, then `vars` is an array starting at the 0th index as your firstly defined variable. If `variables` is an object in the configuration, then `vars` is a string-indexed map and you can also access the variables by name without using `vars` at all. |
## Examples

```yaml
type: 'custom:config-template-card'
variables:
  LIGHT_STATE: states['light.bed_light'].state
  GARAGE_STATE: states['cover.garage_door'].state
entities:
  - light.bed_light
  - cover.garage_door
  - alarm_control_panel.alarm
  - climate.ecobee
card:
  type: "${LIGHT_STATE === 'on' ? 'glance' : 'entities'}"
  entities:
    - entity: alarm_control_panel.alarm
      name: "${GARAGE_STATE === 'open' && states['alarm_control_panel.alarm'].state === 'armed_home' ? 'Close the garage!' : ''}"
    - entity: binary_sensor.basement_floor_wet
    - entity: climate.ecobee
      name: "${states['climate.ecobee'].attributes.current_temperature > 22 ? 'Cozy' : 'Too Hot/Cold'}"
    - entity: cover.garage_door
    - entity: "${LIGHT_STATE === 'on' ? 'light.bed_light' : 'climate.ecobee'}"
      icon: "${GARAGE_STATE === 'open' ? 'mdi:hotel' : '' }"
```

What this example does:

- Uses `variables` as named values (`LIGHT_STATE`, `GARAGE_STATE`) so templates are easier to read.
- Uses `entities` as the watch list; when any listed entity changes, the card re-evaluates templates.
- Uses `card` as the render target, and even templates the `card.type` itself (`glance` vs `entities`).
- Templates specific row properties (`name`, `entity`, `icon`) so content changes live based on state.
- Demonstrates that nearly any string field inside the target card config can be templated.

### Templated entities example

```yaml
type: 'custom:config-template-card'
variables:
  - states['sensor.light']
entities:
  - '${vars[0].entity_id}'
card:
  type: light
  entity: '${vars[0].entity_id}'
  name: "${vars[0].state === 'on' ? 'Light On' : 'Light Off'}"
```

What this example does:

- Uses `variables` in array mode, so values are referenced by index (`vars[0]`).
- Uses a templated item in `entities`, meaning the watched entity itself is dynamic.
- Renders a `card` target (`light` card) whose `entity` and `name` come from templates.
- Shows a common pattern where one sensor (or helper) points to the active entity to display.

### Picture-elements card example

```yaml
type: picture-elements
image: https://upload.wikimedia.org/wikipedia/commons/4/49/Koala_climbing_tree.jpg
elements:
  - type: 'custom:config-template-card'
    variables:
      - states['light.bed_light'].state
    entities:
      - light.bed_light
      - sensor.light_icon_color
    element:
      type: icon
      icon: "${vars[0] === 'on' ? 'mdi:home' : 'mdi:circle'}"
      style:
        '--paper-item-icon-color': '${ states[''sensor.light_icon_color''].state }'
    style:
      top: 47%
      left: 75%
```

What this example does:

- Embeds `custom:config-template-card` inside a native `picture-elements` card.
- Uses `element` (not `card`/`row`) as the render target, because picture-elements expects elements.
- Uses wrapper-level `style` (`top`, `left`) to position the template card in the image canvas.
- Uses `element.style` to style the inner rendered element (icon color), independent of wrapper placement.
- Uses `entities` to watch both the light state and color source sensor for live icon updates.

Note: The `style` object on the element configuration is applied to the element itself, the `style` object on the `config-template-card` is applied to the surrounding card, both can contain templated values. For example, in order to place the card properly, the `top` and `left` attributes must always be configured on the `config-template-card`.

### Entities card example

```yaml
type: entities
entities:
  - type: 'custom:config-template-card'
    variables:
      - states['light.bed_light'].state
    entities:
      - light.bed_light
    row:
      type: section
      label: "${vars[0] === 'on' ? 'Light On' : 'Light Off'}"
  - entity: light.bed_light
```

What this example does:

- Embeds `custom:config-template-card` as an item inside a native `entities` card list.
- Uses `row` as the render target, which is the correct mode for rows inside entities cards.
- Uses one watched entity and one array variable to keep logic minimal.
- Dynamically changes the section label so the row text reflects live entity state.

## Defining global functions in variables

If you find yourself having to rewrite the same logic in multiple locations, you can define global methods inside Config Template Card's variables, which can be called anywhere within the scope of the card:

```yaml
type: 'custom:config-template-card'
  variables:
    setTempMessage: |
      temp => {
        if (temp <= 19) {
            return 'Quick, get a blanket!';
        }
        else if (temp >= 20 && temp <= 22) {
          return 'Cozy!';
        }
        return 'It's getting hot in here...';
      }
    currentTemp: states['climate.ecobee'].attributes.current_temperature
  entities:
    - climate.ecobee
  card:
    type: entities
    entities:
      - entity: climate.ecobee
        name: '${ setTempMessage(currentTemp) }'
````

What this example does:

- Uses object-style `variables` to define both a reusable function (`setTempMessage`) and data (`currentTemp`).
- Demonstrates that templates can call custom functions, not just simple expressions.
- Uses `entities` to watch only what the template depends on (`climate.ecobee`).
- Keeps card config clean by moving conditional text logic into a reusable variable function.

## Dashboard wide variables

If you need to use the same variable in multiple cards, then instead of defining it in each card's `variables` you can do that once for the entire dashboard.

```yaml
title: My dashboard

config_template_card_vars:
  - states['sensor.light'].state

views:
```

What this example does:

- Defines `config_template_card_vars` at dashboard root so many cards can reuse shared variables.
- Avoids repeating identical variable expressions in every individual card config.
- Supports both array and object forms, same as local `variables`.
- When both dashboard and local variables are arrays, dashboard entries come first in `vars`.

Both arrays and objects are supported, just like in card's local variables. It is allowed to mix the two types, i.e. use an array in dashboard variables and an object in card variables, or the other way around. If both definitions are arrays, then dashboard variables are put first in `vars`. In the mixed mode, `vars` have array indices and as well as variable names.

### Note: All templates must be enclosed by `${}`

[Troubleshooting](https://github.com/thomasloven/hass-config/wiki/Lovelace-Plugins)

## When a template fails

If a template or variable throws an error (for example reading `.state` of an entity that does not exist), the error is logged to the browser console with the template and variables involved, and the card keeps rendering:

- A value that is a single template becomes `null`, so the wrapped card falls back to its default (for example the entity's own name).
- A template inside a longer string is replaced by `<error>`.
- A variable that fails becomes `null`.
- An entry in `entities` that fails is not watched until it evaluates again.

Use optional chaining for entities that may be missing: `${states['sensor.maybe']?.state ?? 'unknown'}`.

## Nesting config-template-cards

A `custom:config-template-card` nested inside another one (for example inside a `vertical-stack`) evaluates its own templates with its own `variables`; the outer card leaves that part of its configuration untouched. Use dashboard-wide variables for values both need.

## Developers

Clone the repository, run `corepack enable`, then `yarn install --immutable` and `yarn build`. The build runs lint, typecheck, the vitest suite, and rollup in that order. `dist/config-template-card.js` is committed; CI fails when it differs from a fresh build, so rebuild and commit it with every source change.

## Versioning and releases

Versions are CalVer `YYYY.MM.DD.N`; tags carry the bare number, matching the tag style upstream used. The root `VERSION` file and `CARD_VERSION` in `src/const.ts` must agree, and `.release.json` names both. `package.json` stays at an inert `0.0.0` because Yarn requires SemVer there.

A merge to `main` is the only release path. `Release` runs on every push to `main`: it validates the version, rebuilds the card and checks the committed dist matches, creates the tag, drafts the release with `dist/config-template-card.js` and its SHA-256 attached, and publishes it. `Prepare release` runs after every successful `Release` and, when release-bearing files changed since the last tag, writes the next version, rebuilds `dist`, and opens an auto-merging PR through the release GitHub App (variable `RELEASE_AUTOMATION_CLIENT_ID`, secret `RELEASE_AUTOMATION_PRIVATE_KEY`). Without those credentials, run `python scripts/set_version.py --next-from-tags`, `yarn rollup`, commit both, and open a PR; the merge publishes.

[commits-shield]: https://img.shields.io/github/commit-activity/y/trooperthorn/ha_card_config-template.svg?style=for-the-badge
[commits]: https://github.com/trooperthorn/ha_card_config-template/commits/main
[discord]: https://discord.gg/Qa5fW2R
[discord-shield]: https://img.shields.io/discord/330944238910963714.svg?style=for-the-badge
[forum-shield]: https://img.shields.io/badge/community-forum-brightgreen.svg?style=for-the-badge
[forum]: https://community.home-assistant.io/t/100-templatable-lovelace-configuration-card/105241
[license-shield]: https://img.shields.io/github/license/trooperthorn/ha_card_config-template.svg?style=for-the-badge
[maintenance-shield]: https://img.shields.io/badge/maintainer-trooperthorn-blue.svg?style=for-the-badge
[releases-shield]: https://img.shields.io/github/release/trooperthorn/ha_card_config-template.svg?style=for-the-badge
[releases]: https://github.com/trooperthorn/ha_card_config-template/releases
