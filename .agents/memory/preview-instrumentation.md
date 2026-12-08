---
name: JSX generics and preview instrumentation
description: Development preview instrumentation can break otherwise valid explicit generic JSX calls.
---
Avoid explicit JSX type arguments when props can infer the generic type.

**Why:** The preview instrumentation inserts attributes before the type argument in a generic JSX component invocation, creating invalid JSX even when TypeScript checks pass.

**How to apply:** Prefer inferred generic types at JSX call sites. If inference widens props, specialize outside JSX with a typed alias, then render that alias. If typechecking passes but Vite reports an unexpected token after an injected component-name attribute, inspect generic JSX arguments before changing the component logic or disabling instrumentation.
