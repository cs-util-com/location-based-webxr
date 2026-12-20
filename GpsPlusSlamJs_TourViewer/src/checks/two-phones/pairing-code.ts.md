# pairing-code.ts

## Purpose

The few parts of a WebRTC offer or answer that differ from one to the next, packed into text short enough for a QR code on a phone's screen. The rest of an offer is the same every time and is written again on the other phone.

## Public API

- `payloadFromSdp(sdp, role, pairId) -> PairingPayload` - takes the parts out; throws when one is missing.
- `sdpFromPayload(payload) -> string` - the offer or answer the other browser needs.
- `encodePairing(payload) -> string`, `decodePairing(text) -> PairingPayload` - the code; decoding throws words to show.
- `isPairingCode(text)` - whether the text is a code of this page.
- `ownCandidates(sdp) -> OwnCandidate[]` - every address the phone found, also those no code carries.
- `isPrivateIpv4(address)` - an address of a home network or a hotspot.

## Invariants & assumptions

- A code is `TPC1` and then RFC 4648 base32 (the framework's `qr-payload/base32up`): capital letters and digits only, which a QR code stores in 5.5 bits each instead of 8. Spaces, line breaks and small letters do not matter when it is pasted.
- It holds the role, a 16-bit pair id (an answer repeats the offer's), the ICE name and password, the certificate's SHA-256, and up to five UDP addresses, at most two of them longer than IPv4.
- The local network's addresses come first, then hidden names (`.local`), then the mobile network's. No address range is assumed: a hotspot picks its own.
- Sizes, held by a test: one IPv4 address gives at most 122 letters and 37 x 37 squares; the most addresses give at most 221 letters and 49 x 49 squares. That is for the link name of 4 letters and the password of 24 that Chrome writes; longer ones make the code larger, they are not refused.
- The last four bytes are the CRC-32 of the rest, which finds every wrong letter and every swapped pair. Without it a typing mistake would look like a hotspot that does not work.
- A code that is cut short, too long, mistyped or of another kind is refused.

## Tests

- `pairing-code.test.ts`: what a rebuilt offer holds, the order of the addresses, the size, random contents there and back, pasted, cut and mistyped codes.
