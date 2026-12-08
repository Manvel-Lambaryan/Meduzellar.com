import type { Metadata } from 'next';
import '../../barev/welcome-theme.css';
import { ReviewQueue } from './review-queue';

export const metadata: Metadata = { title: 'Review · Meduzellar' };

export default function ReviewPage() {
  return <ReviewQueue />;
}
