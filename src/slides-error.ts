/** A change the deck model refuses, or input it cannot read; its message is meant for the user or the assistant. */
export class SlidesError extends Error {
    /**
     * @param message - what is wrong, in a sentence
     */
    constructor(message: string) {
        super(message);
        this.name = "SlidesError";
    }
}
