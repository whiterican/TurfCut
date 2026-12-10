/** Where to get directions to a staging point: the phone's maps app, from the words the organizer wrote (nothing is geocoded here). */
export const directionsHref = (staging: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(staging)}`;
/**
 * Ways out of the app to a door: the phone's own maps apps, opened by the reader tapping one. The address goes
 * nowhere until that tap, and then only to the app they chose. Both links ask for driving directions from where
 * the reader is; the maps app, not Turfcut, asks to use the phone's location.
 */

/** Apple Maps: opens the app on an iPhone or a Mac, the website elsewhere. */
export const appleMapsUrl = (address: string) => `https://maps.apple.com/?daddr=${encodeURIComponent(address)}&dirflg=d`;

/** Google Maps: opens the app where it is installed, the website elsewhere. */
export const googleMapsUrl = (address: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}&travelmode=driving`;
