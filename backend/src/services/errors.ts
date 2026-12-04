// The manifest's subPath folder is only created on the game's first start.
export class MissingSaveFolderError extends Error {
    constructor() {
        super("This server hasn't created its save folder yet. Start it once first.");
        this.name = 'MissingSaveFolderError';
    }
}
