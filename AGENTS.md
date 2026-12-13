
Every use pnpm

Recomended workflow

```mermaid

flowchart LR
    A([Start]) --> B["[main] Define Scope & Contract<br/>Inputs & Outputs"]
    B --> C["[tester] RED: Black-Box Test<br/>Public API only"]
    C --> D{Fails?}
    D -- No --> C
    D -- Yes --> E["[builder] GREEN: Minimal Code"]
    E --> F{Passes?}
    F -- No --> E
    F -- Yes --> G["[builder] REFACTOR: Clean Internals<br/>Tests untouched"]
    G --> H{Passes?}
    H -- No --> G
    H -- Yes --> I{More cases?}
    I -- Yes --> B
    I -- No --> J["[main] Verify"]
    J --> K{Approved?}
    K -- No --> B
    K -- Yes --> L([End])

```

Code is our SSOT: write self-documenting code, avoid inline comments, and document only the why (product/business), never the how



