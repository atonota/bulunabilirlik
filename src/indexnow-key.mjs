/** IndexNow key rule: 8 to 128 characters, letters (a-z, A-Z), digits and dashes. */
export const isValidKey = (key) => typeof key === 'string' && /^[A-Za-z0-9-]{8,128}$/.test(key);
