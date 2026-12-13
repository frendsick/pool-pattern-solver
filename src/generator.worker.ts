import { solveRequest } from './generation';
import type { GenerationRequest } from './generation';

self.onmessage = ({ data }: MessageEvent<GenerationRequest>) => {
  self.postMessage(solveRequest(data));
};
