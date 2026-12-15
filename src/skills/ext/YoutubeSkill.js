import { AgentSkill } from '../../AgentSkill.js';

export class YoutubeSkill extends AgentSkill
{
  #apiKey;
  #url;
  #settings;

  constructor({ apiKey, url, settings } = {})
  {
    super();
    this.#apiKey = apiKey;
    this.#url = url?.trim().replace(/\/+$/, '') || 'https://api.supadata.ai/v1';
    this.#settings = settings;
    this.description = 'Retrieves timestamped YouTube video transcripts from existing subtitles and automatically generated captions.';
    this.tools = [{
      type: 'function',
      name: 'youtube_get_transcript',
      description: 'Get the complete timestamped transcript from existing captions on a public YouTube video.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Public YouTube video URL, such as a watch, youtu.be, Shorts, or live replay URL.' },
          lang: { type: 'string', minLength: 1, description: 'Preferred subtitle language code, e.g. en, fr, or zh-TW.' },
        },
        required: ['url'],
        additionalProperties: false,
      },
    }];
  }

  get usage()
  {
    return `
      - Call youtube_get_transcript with a public YouTube video URL and an optional preferred language code (lang).
      - This tool only retrieves existing YouTube captions, including YouTube's automatic captions. It never starts AI transcription.
      - If the requested language is unavailable, use the returned lang to identify the actual transcript language.
      - Each content segment contains text, offset and duration in milliseconds, and its language.
      - If the result is stored in a temporary file, read it with temp_file_read using the returned tempFileName.
      - If no existing captions are available, report that rather than attempting generation.
    `;
  }

  async youtube_get_transcript({ url, lang })
  {
    const videoId = this.#getVideoId(url);
    if (!videoId)
    {
      throw this._invalidToolArgument('youtube_get_transcript', 'url', 'Expected a valid YouTube video URL, not a channel or playlist URL.');
    }

    const configuration = this.#settings ? await this.#settings : { apiKey: this.#apiKey, url: this.#url };
    if (!configuration.apiKey)
    {
      throw new Error('YoutubeSkill requires a Supadata API key.');
    }

    const httpSkill = this.agent?.skills.get('HttpSkill');
    if (!httpSkill)
    {
      throw new Error('HttpSkill must be registered to retrieve YouTube transcripts.');
    }

    const base = configuration.url?.trim().replace(/\/+$/, '') || 'https://api.supadata.ai/v1';
    const endpoint = new URL(`${base}/transcript`);
    endpoint.searchParams.set('url', `https://www.youtube.com/watch?v=${videoId}`);
    endpoint.searchParams.set('mode', 'native');
    endpoint.searchParams.set('text', 'false');
    if (lang !== undefined)
    {
      endpoint.searchParams.set('lang', lang);
    }

    let response;
    try
    {
      response = await httpSkill.get({
        url: endpoint.href,
        headers: [{ name: 'x-api-key', value: configuration.apiKey }, { name: 'Accept', value: 'application/json' }],
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
    }
    catch (error)
    {
      if (error.name === 'TimeoutError')
      {
        throw new Error('Supadata timed out while retrieving the YouTube transcript.');
      }
      throw new Error('Could not reach Supadata to retrieve the YouTube transcript.');
    }

    if (response.status !== 200)
    {
      throw this.#transcriptError(response.status);
    }

    let result;
    try
    {
      result = JSON.parse(response.body);
    }
    catch
    {
      throw new Error('Could not read the native YouTube transcript response from Supadata.');
    }

    if (!Array.isArray(result?.content) || typeof result.lang !== 'string' || !Array.isArray(result.availableLangs))
    {
      throw new Error('Supadata returned an unexpected response for a native YouTube transcript.');
    }

    return { content: result.content, lang: result.lang, availableLangs: result.availableLangs };
  }

  #getVideoId(url)
  {
    let parsed;
    try
    {
      parsed = new URL(url);
    }
    catch
    {
      return null;
    }

    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.port)
    {
      return null;
    }

    let videoId;
    if (parsed.hostname === 'youtu.be')
    {
      videoId = parsed.pathname.match(/^\/([^/]+)\/?$/)?.[1];
    }
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(parsed.hostname))
    {
      videoId = parsed.pathname === '/watch'
        ? parsed.searchParams.get('v')
        : parsed.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/)?.[1];
    }

    return /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : null;
  }

  #transcriptError(status)
  {
    switch (status)
    {
      case 202: return new Error('Supadata unexpectedly queued the native transcript request instead of returning existing captions.');
      case 206: return new Error('No existing YouTube captions are available for this video.');
      case 400: return new Error('Supadata rejected the transcript request. Check the video URL and preferred language code.');
      case 401: return new Error('Supadata rejected the configured API key.');
      case 402: return new Error('Supadata denied the native transcript request. Check your plan and billing settings.');
      case 403:
      case 404: return new Error('Supadata could not access this YouTube video. Check that it is public and playable.');
      case 429: return new Error('Supadata request rate limit or credit quota exceeded.');
      default: return new Error(`The Supadata API could not retrieve the native YouTube transcript (HTTP ${status}).`);
    }
  }
}
