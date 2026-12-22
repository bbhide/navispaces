/** How many projects fit side by side before the table stops being readable. */
export const MAX_COMPARE = 4;

/** The address of a comparison. Older links used ?a= and ?b=, which the page still reads. */
export const compareHref = (slugs: string[]) => `/compare?p=${slugs.slice(0, MAX_COMPARE).join(",")}`;

/** "A", "A and B", "A, B and C". */
export const listNames = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

export const COUNT_WORD = ["", "one", "two", "three", "four"];
