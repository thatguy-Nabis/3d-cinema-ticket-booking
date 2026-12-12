import { VIDEO_SRC } from './media.config';

export type Showtime = {
  id: string;
  label: string;
  seed: number;
};

export const SHOWTIMES: readonly Showtime[] = [
  { id: 'st-1630', label: '4:30 PM', seed: 104729 },
  { id: 'st-1915', label: '7:15 PM', seed: 224737 },
  { id: 'st-2200', label: '10:00 PM', seed: 350377 },
] as const;

export const MOVIE = {
  title: 'Placeholder Feature',
  format: 'IMAX LASER',
  duration: '2h 28m',
  videoSrc: VIDEO_SRC,
} as const;
