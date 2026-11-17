# Frontend

## Good to know

- Use Nuxt's auto import feature
- Use reactive prop destructuring for props and defaults in Vue components. Don't use `withDefaults`
- Data loading (rule of thumb)
  - Fetch data at the page level with a top-level await, throw `createError` if a fetch fails
  - Pages render only once their data exists, so loading states are rarely needed
  - Parallelize where possible with `Promise.all`
  - Fetching inside a component can be ok if there is a good reason

## E2E tests

- E2E tests are expensive, only run targeted tests. Don't run the full test suite without asking
- Run tests in the frontend folder with `pnpm exec playwright test <options>`
- Use `--project chromium` by default unless testing cross-browser issues
- Use `--grep "test name"` to filter tests
- Tag E2E tests you touch with the current ticket ID. Don't tag if the number is a dummy
- If a large amount of unrelated tests fail due to data mismatches:
  - I likely started the backend with the wrong data
  - Stop and let me know in that case

## Unit tests

- Put unit tests next to the file they're testing: `<filename>.spec.ts`
- Tests go in a describe block with the name of the file: `describe("<filename without ext>" ...`
- Render components with `renderSuspended` from `@nuxt/test-utils/runtime`
- Do not stub components if it can be avoided
- Use `userEvent` for firing events
- Component unit tests should cover at least the following (if applicable):
  - The component renders without error with reasonable defaults
  - Props are reflected correctly in the UI
  - Slots are rendered. If slots are scoped, the scope is passed correctly
  - All defined events are emitted as expected
  - ARIA attributes are set correctly
  - All defined models work as expected
  - Expected interactions work, even if not explicitly defined as an event (e.g. click)

## Storybook and components in `frontend/src/components/ui/`---must always apply

- Portable, can't depend on Nuxt-specific functionality or components outside of `ui/`
- Ok to depend on `utils/` and `composables/`, provided those depend on Nuxt either
- They can't use auto-imports or aliases. Use relative imports instead
- They have a story named like `ComponentName.stories.ts`, placed next to the component
- Components are allowed to import icons from `~icons`, and to use Tailwind
- Storybook does not understand any Nuxt-magic such as aliases, auto-imports, and globals. Stories of components relying on them will crash.
