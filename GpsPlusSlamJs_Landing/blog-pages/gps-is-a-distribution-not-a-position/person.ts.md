# `person.ts`

**Purpose:** the person with the phone, and the ring on the ground that invites
to drag.

## Public API

- `paintPerson(brush, me)`: turned to `me.a`, in the step `me.step`.
- `paintHandle(brush, me, isHeld, beat)`.

## Invariants & assumptions

- The arm and the leg on the reader's side are painted last, so the figure reads
  from every direction.

## Example

```ts
paintPerson(brush, story.me);
```

## Tests

None: drawing code, checked by eye.
