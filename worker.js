// taylor.fyi/skills: the page and the zips it serves, all static (public/).
export default { fetch: (req, env) => env.ASSETS.fetch(req) };
