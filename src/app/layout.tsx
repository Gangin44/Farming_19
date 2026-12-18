import './globals.css';
import './platform.css';
export const metadata = {title:'이어온 | 나의 진로와 배움',description:'관심에서 목표까지, 대학생 멘토와 함께하는 나의 배움'};
export default function Layout({children}:{children:React.ReactNode}){
 return <html lang="ko"><body>{children}</body></html>;
}
