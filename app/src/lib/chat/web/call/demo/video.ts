// Stand-in: the website's demo mode does not exist in the app (app.demo is always false).
export const fakeStream = (_label: string, _hue: number, _screen = false): MediaStream => new MediaStream()
