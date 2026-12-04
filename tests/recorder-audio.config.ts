import config from '../playwright.config';

export default { ...config, testMatch: '**/recorder-audio.spec.ts' };
