import type { Metadata } from "next";
import Link from "next/link";
import "@/app/(metro)/[network]/sobre/page.css";

export const metadata: Metadata = { title: "Sobre" };

export default function AboutPage() {
  return (
    <section id="aboutView" className="view active">
      <section className="results visible">
        <div className="section-heading">
          <p className="eyebrow">Sobre</p>
          <h2>Criador do site</h2>
        </div>
        <div className="about-copy">
          <p>
            <strong>Criado por Pedro Coelho</strong>
          </p>
          <p>
            <a
              href="https://github.com/pecoelho01"
              target="_blank"
              rel="noreferrer"
            >
              github.com/pecoelho01
            </a>
          </p>
          <p>
            Este site foi criado para consultar rapidamente os próximos metros
            em Lisboa e no Porto, com uma interface simples e focada no
            essencial.
          </p>
          <p>
            Projeto independente, usando dados disponibilizados pelas APIs e
            fontes abertas dos operadores.
          </p>
          <p>
            Os dados de Lisboa dependem de fontes externas.
            <Link className="about-status-link" href="/status">Estado das fontes de dados</Link>
          </p>
          <div className="feedback-box">
            <p>
              <strong>Feedback</strong>
            </p>
            <p>
              Encontraste algum problema ou tens uma sugestão? Envia-me uma
              mensagem para ajudar a melhorar o site.
            </p>
            <a
              className="feedback-link"
              href="mailto:pmcoelho406@gmail.com?subject=Feedback%20MetroLiveTime"
            >
              pmcoelho406@gmail.com
            </a>
          </div>
        </div>
      </section>
    </section>
  );
}
