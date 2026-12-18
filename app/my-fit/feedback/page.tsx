import { Suspense } from "react";
import FeedbackForm from "./form";
export default function FeedbackPage(){return <Suspense fallback={<p className="p-5">착용 기록을 준비하고 있습니다.</p>}><FeedbackForm/></Suspense>;}
