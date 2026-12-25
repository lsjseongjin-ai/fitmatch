import Image from "next/image";
import Link from "next/link";
import { demoInputs, demoProductKey, demoReference } from "../lib/embed/demo";
import { recommendEmbedSize } from "../lib/embed/recommendation";
import "./landing.css";

const demoUrl = "/shop-demo.html?preview=1";
const result = recommendEmbedSize(demoProductKey, demoInputs);
const best = result.status === "success" ? result.results[0] : undefined;
const fields = [
  ["waist", "허리 단면"], ["thigh", "허벅지 단면"], ["length", "총장"],
] as const;

function DemoLink({ secondary = false }: { secondary?: boolean }) {
  return <a className={secondary ? "fm-secondaryButton" : "fm-primaryButton"} href={demoUrl}>
    사이즈 추천 체험하기 <span aria-hidden="true">↗</span>
  </a>;
}

function Diff({ value }: { value: number }) {
  return <>{value > 0 ? "+" : ""}{value.toFixed(1)} cm</>;
}

export default function Home() {
  return (
    <div className={"fm-landing"}>
      <header className={"fm-header"}>
        <div className={"fm-headerInner"}>
          <Link href="/" className={"fm-logo"} aria-label="FITMATCH 홈">fitmatch<span>.</span></Link>
          <nav className={"fm-nav"} aria-label="서비스 메뉴">
            <Link href="/size-check">사이즈 확인</Link>
            <a href="#for-shops">쇼핑몰 연동</a>
            <Link href="/fit-search">맞춤 상품 검색</Link>
          </nav>
          <div className={"fm-headerActions"}>
            <Link href="/my-fit">MY FIT</Link>
            <Link href="/cart">장바구니</Link>
            <a className={"fm-headerButton"} href="/demo">체험하기 <span aria-hidden="true">↗</span></a>
          </div>
        </div>
      </header>

      <main>
        <section className={"fm-hero"} aria-labelledby="hero-title">
          <div className={"fm-heroCopy"}>
            <p className={"fm-eyebrow"}>FIT INTELLIGENCE FOR EVERYDAY SHOPPING</p>
            <h1 id="hero-title">옷은 취향대로.<br />사이즈는 <em>확신 있게.</em></h1>
            <p className={"fm-heroDescription"}>가장 잘 맞는 내 옷이 기준이 됩니다. 구매 전 실측을 비교해 알맞은 사이즈를 찾고, 사이즈표 앞에서의 고민을 덜어보세요.</p>
            <div className={"fm-actions"}>
              <Link className={"fm-primaryButton"} href="/fit-search">내 핏과 비슷한 상품 찾기 <span aria-hidden="true">→</span></Link>
              <Link className={"fm-textLink"} href="/size-check">구매할 상품 사이즈 확인 <span aria-hidden="true">→</span></Link>
            </div>
            <p className={"fm-smallNote"}><Link href="/demo" className="underline">가입 없이 예시로 체험하기 →</Link></p>
          </div>
          <div className={"fm-heroVisual"}>
            <Image src="/fitmatch-hero.jpg" fill sizes="(max-width: 760px) 100vw, 50vw" alt="차분한 스튜디오에서 데님과 여유로운 실루엣의 팬츠를 입은 두 모델" className={"fm-photo"} priority />
            {best && <div className={"fm-resultCard"}>
              <div className={"fm-resultTop"}><span className={"fm-resultBrand"}>fitmatch.</span><span className={"fm-exampleTag"}>예시 비교</span></div>
              <p className={"fm-resultProduct"}>{best.product.name}</p>
              <p className={"fm-resultReference"}>기준 옷: {demoReference.name} {demoReference.sizeLabel}</p>
              <div className={"fm-resultMain"}>
                <div><span className={"fm-resultLabel"}>추천 사이즈</span><strong>{best.product.sizeLabel}</strong></div>
                <div className={"fm-score"}><strong>{best.score}<small>점</small></strong><span>실측 유사도</span></div>
              </div>
              <div className={"fm-meter"}><div style={{ width: `${best.score}%` }} /></div>
              <dl className={"fm-differences"}>
                {fields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd><Diff value={best.differences[key] ?? 0} /></dd></div>)}
              </dl>
              <a href={demoUrl} className={"fm-cardLink"}>추천 결과 직접 확인 <span aria-hidden="true">↗</span></a>
            </div>}
          </div>
        </section>

        <section className={"fm-statement"} id="solution">
          <div className={"fm-container"}>
            <p className={"fm-eyebrow"}>THE FITMATCH SOLUTION</p>
            <h2>같은 M이어도,<br className={"fm-mobileBreak"} /> 같은 핏은 아닙니다.</h2>
            <p className={"fm-sectionIntro"}>브랜드마다 다른 사이즈 기준을 일일이 비교하지 않도록. FITMATCH는 이미 잘 맞는 옷과 구매할 옷의 실측 차이를 계산합니다.</p>
            <div className={"fm-steps"}>
              <article>
                <div className={"fm-stepVisual"}><div className={"fm-wardrobeIllustration"}><i /><i /><i /></div></div>
                <h3>내 기준 옷을 등록</h3><p>내 옷의 구매 사이즈와 확인한 실측을 등록합니다.</p>
                <Link href="/my-fit">내 옷 등록하기 <span aria-hidden="true">→</span></Link>
              </article>
              <article>
                <div className={"fm-stepVisual"}><div className={"fm-comparisonIllustration"}><div><span>내 옷</span><strong>35.0</strong><small>cm</small></div><span aria-hidden="true">↔</span><div><span>새 옷</span><strong>35.5</strong><small>cm</small></div></div></div>
                <h3>구매 전 핏 비교</h3><p>허리, 허벅지, 총장 등 실제 치수의 차이를 확인하고 사이즈별로 비교합니다.</p>
                <Link href="/size-check">구매 전 비교하기 <span aria-hidden="true">→</span></Link>
              </article>
              <article>
                <div className={"fm-stepVisual"}><div className={"fm-sizeIllustration"}><span>25</span><strong>27 <small>추천</small></strong><span>29</span><span>31</span></div></div>
                <h3>사이즈를 선택</h3><p>기준 옷과 실측이 가장 가까운 사이즈를 확인하고 구매 여부를 결정합니다.</p>
                <Link href="/my-fit">MY FIT 관리하기 <span aria-hidden="true">→</span></Link>
              </article>
            </div>
          </div>
        </section>

        <section className={"fm-shops"} id="for-shops">
          <div className={"fm-container" + " " + "fm-split"}>
            <div className={"fm-shopPreview"}>
              <div className={"fm-shopTop"}><strong>DEMO STORE</strong><span>상품 상세</span></div>
              <div className={"fm-shopProduct"}>
                <div className={"fm-shopPhoto"}><Image src="/fitmatch-hero.jpg" fill sizes="180px" alt="팬츠 착용 이미지 예시" /></div>
                <div><p>Basic Straight Denim</p><strong>55,000원</strong><div className={"fm-shopSizes"}><span>25</span><span>27</span><span>29</span><span>31</span></div></div>
              </div>
              <a className={"fm-shopWidget"} href={demoUrl}><strong>fitmatch.</strong><span>내 사이즈 확인하기 ↗</span></a>
              <p className={"fm-shopCaption"}>가상 쇼핑몰의 연동 화면 예시</p>
            </div>
            <div>
              <p className={"fm-eyebrow"}>FOR FASHION STORES</p>
              <h2>고객이 사이즈를<br />고르는 순간에, FITMATCH.</h2>
              <p className={"fm-sectionIntro"}>상품 상세 페이지에 사이즈 추천 기능을 제공하세요. 고객이 쇼핑몰을 떠나지 않고 내 옷을 기준으로 비교할 수 있도록 돕습니다.</p>
              <ul className={"fm-benefits"}><li>상품별 복수 사이즈 실측 관리</li><li>쇼핑몰 내에서 확인하는 추천 위젯</li><li>사이즈 선택의 불확실성을 줄이는 비교 정보</li></ul>
              <div className={"fm-actions"}><DemoLink secondary /><Link className={"fm-textLink"} href="/seller/center">판매자 센터 <span aria-hidden="true">→</span></Link></div>
              <p className={"fm-smallNote"}>현재 로컬 연동 데모이며 실제 쇼핑몰 도입 및 효과는 검증 예정입니다.</p>
            </div>
          </div>
        </section>

        <section className={"fm-discovery"}>
          <div className={"fm-container" + " " + "fm-discoveryInner"}>
            <div>
              <p className={"fm-eyebrow"}>FIND YOUR FIT</p>
              <h2>좋아하는 핏으로<br />새로운 옷을 발견하세요.</h2>
              <p className={"fm-sectionIntro"}>잘 맞는 바지 하나를 기준으로 승인된 다른 상품의 실측을 비교할 수 있어요. 핏이 비슷한 상품을 먼저 찾고 그 안에서 취향대로 골라보세요.</p>
              <div className={"fm-actions"}><Link href="/fit-search" className={"fm-primaryButton"}>맞춤 상품 찾기 <span aria-hidden="true">→</span></Link><Link href="/my-fit" className={"fm-textLink"}>내 옷장 보기 →</Link></div>
            </div>
            <div className={"fm-discoveryPhoto"}><Image src="/fitmatch-hero.jpg" fill sizes="(max-width: 760px) 100vw, 45vw" alt="서로 다른 소재와 실루엣의 팬츠를 입은 모델" /></div>
          </div>
        </section>

        <section id="faq" className={"fm-faq" + " " + "fm-container"}>
          <h2>자주 묻는 질문</h2>
          <div className={"fm-faqList"}>
            <details><summary>실측을 직접 재야 하나요?</summary><p>먼저 예시로 체험할 수 있습니다. 내 옷을 등록할 때 상품명, URL, 사이즈표 사진으로 정보를 가져오거나 저장된 프로필을 이용할 수 있고, 필요한 경우 직접 입력하거나 수정합니다.</p></details>
            <details><summary>추천 사이즈가 실제로 잘 맞는다는 뜻인가요?</summary><p>추천은 입력한 의류 실측과 상품 실측의 유사도를 기준으로 합니다. 소재, 신축성, 체형과 개인 선호에 따라 실제 착용감은 달라질 수 있습니다.</p></details>
            <details><summary>지금 어떤 상품을 비교할 수 있나요?</summary><p>현재 승인된 바지 상품을 비교합니다. 판매자가 등록한 가격과 재고 상태는 실시간 정보가 아니므로 구매처에서 확인해 주세요. 예시 상품은 별도 기능 체험에서 이용할 수 있습니다.</p></details>
            <details><summary>쇼핑몰에 바로 설치할 수 있나요?</summary><p>현재는 상품 상세 페이지에 삽입되는 위젯을 로컬 데모에서 확인할 수 있습니다. 실제 운영 쇼핑몰 연동과 상품 정보 연결은 검증 및 개발이 필요합니다.</p></details>
          </div>
        </section>
      </main>

      <footer className={"fm-footer"}><div className={"fm-container" + " " + "fm-footerInner"}>
        <Link href="/" className={"fm-logo"}>fitmatch<span>.</span></Link><p>내게 잘 맞는 옷을 찾는 더 나은 방법.</p>
        <nav aria-label="하단 메뉴"><Link href="/my-fit">MY FIT</Link><Link href="/fit-search">맞춤 상품 검색</Link><a href="#for-shops">쇼핑몰 연동</a><a href="#faq">FAQ</a></nav>
      </div></footer>
    </div>
  );
}
