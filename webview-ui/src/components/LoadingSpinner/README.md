# LoadingSpinner

## Overview

`LoadingSpinner` is a lightweight activity indicator. The ring keeps its circular shape in narrow flex layouts and the caption can wrap.

## Key Props

- `label?: string` - Optional caption rendered next to the spinner, defaults to `"Loading..."`.
- `size?: number | "sm" | "md" | "lg"` - Diameter in pixels or a named preset.
- Inherits standard `div` attributes via `React.HTMLAttributes<HTMLDivElement>` for alignment tweaks.

## Usage

```tsx
import LoadingSpinner from "@valkyr/component-library/LoadingSpinner";

<LoadingSpinner label="Syncing ThorAPI data" size={48} />;
```

## QA Notes

- Uses CSS animation, with a static ring when reduced motion is preferred.
- Honors `style` overrides for flex alignment within custom containers.
