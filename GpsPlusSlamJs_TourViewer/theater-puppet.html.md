# theater-puppet.html

## Purpose

A page to feel on a phone how it is to lead a small figure through the room like a puppet. In the theater the phone is the figure's head; here the figure floats before the phone and stands on what it finds. A build entry linked from nothing (`/tour/theater-puppet.html` on the site).

## What it does

- "Start AR": the squirrel floats in front of the phone. The net of the room appears as the phone's depth comes in, stronger around the figure.
- Where the hand goes below a surface the figure stands on it, and ducks when it is pressed further. A fast swing up out of a duck lets it jump.
- White dots show where nothing is known of the room yet.
- One control: how far in front it floats. One button: the last 10 seconds again and again. Nothing is stored.
- Without AR the page offers a made room: the pointer leads the hand, the wheel or a second finger moves it up and down.

## The address

`ahead`, `duck`, `full`, `jump`, `soft`, `free=1`, `view=desk`: `src/checks/theater-puppet/puppet-settings.ts.md`. "Values in use" shows them, and what was not taken.

## Code and tests

- `src/checks/theater-puppet/`: `puppet-page.ts` wires it. `src/theater/puppet-walk.ts` is the way of the figure. `NOTES.md` there says what was decided and measured.
- Looks: `design.css`, `src/theater/theater.css`, and a block of its own.
- `playwright-tests/theater-puppet.spec.js` drives the made room at a phone's size. How it feels only a phone can show.
