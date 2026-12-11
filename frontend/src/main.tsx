import { StrictMode, lazy, Suspense, useEffect } from "react";
import { hasEditorChanges } from './editor/navigation';
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider, Navigate } from "react-router-dom";
import "./styles.css";
import App from "./App";
import LandingPage from "./components/LandingPage";
const LabsEditor = lazy(() => import('./editor/LabsEditor'));
const editor = <Suspense fallback={<main className="app-shell" role="status">편집기 불러오는 중…</main>}><LabsEditor/></Suspense>;
const router = createBrowserRouter([
  {path:'/',element:<App/>}, {path:'/connect',element:<App/>},
  {path:'/about',element:<LandingPage/>},
  {path:'/labs/rules',element:editor},
  {path:'/labs/rules/:locationId/:ruleId',element:editor},
  {path:'*',element:<Navigate to="/" replace/>}
]);

function BrowserApp(){
  useEffect(()=>{
    const before=(event:BeforeUnloadEvent)=>{if(hasEditorChanges()){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',before);
    return()=>window.removeEventListener('beforeunload',before);
  },[]);
  return <RouterProvider router={router}/>;
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserApp/>
  </StrictMode>
);
