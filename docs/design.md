# Design

## What the card does

`config-template-card` wraps one card, row, or picture-elements element. On every render it walks the wrapped configuration and builds a new copy in which every string containing `${` is replaced by the result of evaluating that string as JavaScript (the stored configuration is never modified), and asks Home Assistant's card helpers to create an element from the result, reusing the previous element when the result is unchanged. The `entities` list names the entities whose state changes should trigger that re-evaluation.

## Template evaluation

Every template string is evaluated by a function built with `new Function`. The function's parameters are `hass`, `states`, `user`, `vars`, one parameter per named variable, and finally `__code`; its body is `return eval(__code)`. Two properties of that shape matter.

The `eval` runs inside the function scope, so the named parameters are visible to the user's code by name, which is how a template can write `best_model` instead of `vars.best_model`. The `eval` returns the completion value of the last statement, so both a bare expression (`states['sun.sun'].state`) and a multi-statement block (`let r = []; LIGHTS.forEach(e => r.push(e)); r;`) produce a value. Upstream's beta used `return (${expression})`, which only accepts an expression; that is why 2.0.0-b1 broke every multi-statement variable (upstream issues 191 and 192).

A value that is exactly one `${...}` with no further `${` inside is evaluated bare so its JavaScript type survives: numbers stay numbers, arrays stay arrays, which is what a templated `entities` list or a gauge `max` relies on. Any other string containing `${` is wrapped in backticks and evaluated as a JavaScript template literal, so `sensor.${model}_forecast` interpolates. Backticks inside the string are escaped first. This restores the behaviour of upstream's 1.3.7 line, which the Lit 3 rebuild lost (upstream issue 190).

Variables are evaluated in order: dashboard-level `config_template_card_vars` first, then the card's own `variables`. A card variable can therefore reference a dashboard variable, and a card definition with the same name as a dashboard definition wins.

Variables are evaluated once per `hass` snapshot, not once per template. The merged definitions, their values, and the compiled evaluator are cached in a `WeakMap` keyed by the `hass` object, and the cache is dropped when the configuration object changes. `shouldUpdate` builds the context for the new snapshot and `render` then reuses it, so a card with V variables and T templates evaluates V + T expressions per update instead of V × T. Every template in one render therefore sees the same variable values, including for variables that call `Date.now()`.

The walk stops at any object whose `type` is `custom:config-template-card` and passes it through unevaluated. Such a nested card evaluates its own templates with its own variables; the outer card evaluating them would throw on the inner card's variable names and blank the outer card (upstream commit c0ecba8, PR 205).

A named variable whose name is not a valid JavaScript parameter name (`my-var`, `class`) is not bound by name; it is still evaluated and is read as `vars['my-var']`, and the card logs a warning once. Previously such a name made the evaluator fail to compile and broke every template on the card.

## When a template fails

A template or variable that throws is logged to the console with the template, the failing expression, the variable name, and the variable definitions and values, and the card keeps rendering with a substitute value (upstream commit 0396ead, from upstream PR 159):

- A value that is exactly one `${...}` becomes `null`, so the wrapped card falls back to its default for that option.
- A string with embedded templates is first evaluated as one template literal, as above. When that throws, it is split into text and `${...}` parts (the splitter in `src/template.ts` is upstream's) and each part is evaluated on its own; a failing part becomes `<error>` and the rest of the string still renders. Text parts in this fallback are taken as written, without template-literal escape processing. If every part succeeds on its own, the literal itself was at fault (an invalid escape such as `C:\users`) and that failure is logged.
- A variable that fails becomes `null`, and the context is still cached for that snapshot.

Before this, one throwing template made `render` throw and the card rendered blank. Upstream always evaluates embedded templates part by part; the fork keeps the single template-literal evaluation for the normal case so escape sequences in the text behave as before, and splits only on failure.

## When the card re-renders

`shouldUpdate` returns true when the configuration changed, when the card helpers arrived, or when any entity named in `entities` differs between the previous and current `hass` snapshot (state object identity, then `state`, `last_changed`, `last_updated`). Otherwise it returns false and nothing is re-evaluated, but the wrapped element still receives the new `hass`: the card's `hass` setter pushes every snapshot into the cached element before `shouldUpdate` runs, so the wrapped card keeps its own live updates for entities not listed in `entities`.

The helpers check is the fix for upstream issue 201. `loadCardHelpers` is asynchronous and stores the resolved helpers in a reactive `_helpers` field. When Home Assistant delivers the first `hass` before the helpers resolve, `render` returns an empty template, and the later `_helpers` change must be allowed through `shouldUpdate` or the card stays blank until a watched entity changes. Home Assistant 2026.6 made that ordering common on tab resume, which is why the report count rose then.

`entities` may also be one template string that evaluates to an array. `shouldUpdate` expands the list against both the previous and the current snapshot and re-renders when the lists differ, so a list that switches entities (driven by an `input_select`, say) is picked up even when none of the listed entities changed.

An entity template that fails is logged and left out of the list for that snapshot, so the remaining entities are still watched and the card re-renders once the template resolves. If resolving the list throws for any other reason, `shouldUpdate` allows one render so the error surfaces, then holds until the list resolves again, rather than re-rendering on every `hass` push.

## The wrapped element is reused

`render` caches the element it created together with a key: the kind (card, row or element) plus `JSON.stringify` of the evaluated configuration. When a later render produces the same key with the same card helpers, it sets `hass` on the cached element and returns it, and Lit leaves the node in place. Only a different key, or new helpers, creates a new element. A wrapped card is therefore no longer destroyed and rebuilt on every watched change, and between changes it receives every `hass` push (upstream issues 112, 144, 174, and 45).

The same cache serves `getCardSize` before the first render. A masonry view asks each card for its size before adding it to the page, and Lit does not render a card until it is on the page, so the shadow root is still empty and the card used to report 1, which put every config-template-card in the first column (upstream issue 45). When the card wraps a `card` and has not rendered yet, `getCardSize` waits for the card helpers, evaluates the configuration, creates the wrapped card through the cache, and returns that card's size; the first render then finds the same key and reuses the element. Rows and picture-elements elements still report 1. Upstream commit 6646e09 does the same with a separate one-shot slot for the measured element; the fork's key cache already provides the reuse.

A configuration that JSON cannot compare faithfully, one holding a function, a symbol, a bigint or a cycle, gets no key and a new element on every render, which is the behaviour before the cache.

## What the card cannot do

A watched change that alters the evaluated configuration still recreates the wrapped element, because the helpers offer no way to hand an existing element a new configuration that every card type honours. Cards that keep internal state (an open more-info dialog, a scrolled list) lose it at that point.

## The wrapped card fills its cell

The wrapper `div` carries `height: 100%` so a wrapped card inside a horizontal stack or grid stretches to the row height like its siblings (upstream pull request 158).
