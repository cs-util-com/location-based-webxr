# Theater: one point after the other

A person who made a flat figure answers seven short questions, and each answer
brings a part of it to life. The guess is always marked already, so one tap on
the large button is enough where it is right. The figure, the guess and the
movement come from `../theater-skeleton-shared/`.

- `guide.js` has the questions and the whole state, without a page: what an answer, a step back or a tap on the acting figure leads to. `guide.test.js` holds it to that.
- `view.js` is the stage. While a place is asked for, the figure stands exactly on its picture, and the camera goes near to that part.
- `main.js` shows the state and turns taps into the next one.

## The way through it

- **Chin**, and it nods. **Shoulders**, and it looks around. **Hands**.
- **Each arm:** "Does this arm swing when it walks?" The arm does at once what is chosen.
- **Where the legs begin**, and it walks. **Feet**, and it crosses the stage, talks and turns.
- **"Looks good"** ends it. A tap on a part of the acting figure asks about that part again and comes back.
- **Taps:** 8 when every guess is right. A wrong place costs one tap more, and one more again for "Show all of it" when the right place is out of view. With all places wrong it was 18 for the King and 21 for a painted warrior.
- A reward takes 1.8 s and a tap ends it. Three of them make 5.4 s.

## Rules of the marks

- A finger takes the mark it is on (7 % of the height around it), else one that was not put down yet, else the nearest.
- The magnifier is above the finger, and beside it where the page ends above.
- A tap beside the figure means its nearest place, except where the legs part.
- A pair never changes sides: the figure's right one stays on the picture's left. Crossed arms cannot be said.
- The chin decides where shoulders, hands and legs are looked for. A chin that was moved makes a new guess of all that nobody has confirmed yet.
- Where the guess is less sure than 0.5 the whole figure is shown. Between 0.4 and 0.6 this is the same for the King; above 0.6 every pair of shoulders would be shown small. Provisional, like the 7 %: tried with few figures.
- An answer is kept for each figure on this device. Whoever opens it again sees it act at once.

## Known limits

- Whether an arm swings is guessed for the guessed hand. When a hand is moved, that choice is not guessed again.
- The large button is as inviting on a wrong guess as on a right one. Who taps through sees a mistake only at the end.
- Elbows and knees cannot be moved here.
- Marks cannot be moved with a keyboard.
- Building the figure after a moved mark takes 0.2 to 0.4 s on a desktop computer. No phone was measured.
