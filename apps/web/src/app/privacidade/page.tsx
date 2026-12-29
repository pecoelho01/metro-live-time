import type { Metadata } from "next";
import Link from "next/link";
import "@/app/legal.css";

export const metadata: Metadata = { title: "Privacidade" };

export default function PrivacyPage() {
  return (
    <main className="shell legal-page">
      <section className="results visible">
        <div className="section-heading">
          <p className="eyebrow">Informação legal</p>
          <h1>Política de privacidade</h1>
        </div>

        <div className="legal-copy">
          <p>Última atualização: 29 de dezembro de 2026.</p>

          <section>
            <h2>Notificações do site e PWA</h2>
            <p>
              Quando ativas alertas no site, o MetroLiveTime guarda um
              identificador aleatório desta instalação, a subscrição Web Push
              fornecida pelo browser e as linhas selecionadas. Não é guardado
              o endereço IP nem o user agent na base de dados de subscrições.
            </p>
            <p>
              Podes desativar os alertas ou remover completamente a subscrição
              deste browser em Definições. Subscrições expiradas ou recusadas
              pelo serviço Push são automaticamente desativadas.
            </p>
          </section>

          <section>
            <h2>Pesquisa de destinos</h2>
            <p>
              Quando escreves um destino, o MetroLiveTime envia o texto da
              pesquisa à Google Places através do seu próprio servidor. A
              Google devolve sugestões de locais e, depois de uma seleção, a
              morada e as coordenadas necessárias para calcular a viagem.
            </p>
            <p>
              A pesquisa utiliza um identificador temporário de sessão. O
              MetroLiveTime não guarda em cache nem mantém um histórico dos
              resultados Google Places.
            </p>
          </section>

          <section>
            <h2>Mapa</h2>
            <p>
              Ao abrir o mapa de Lisboa, o teu browser pede os mapas
              diretamente ao OpenFreeMap, que recebe os dados técnicos do
              pedido, como o endereço IP. Quando o mapa 3D não está
              disponível, o mapa alternativo pede as imagens ao
              OpenStreetMap.
            </p>
          </section>

          <section>
            <h2>Assistentes de IA</h2>
            <p>
              Quando consultas o MetroLiveTime através de um assistente de IA,
              como o ChatGPT ou o Claude, o nosso servidor recebe os dados da
              consulta, como a estação, a rede ou a linha. O MetroLiveTime não
              mantém um histórico destas consultas.
            </p>
            <p>
              A conversa com o assistente é tratada pelo respetivo fornecedor,
              segundo a sua própria política de privacidade.
            </p>
          </section>

          <section>
            <h2>Segurança e prevenção de abuso</h2>
            <p>
              O endereço de rede associado ao pedido pode ser processado
              temporariamente em memória para limitar o número de pedidos.
              Este controlo expira automaticamente e não é usado para criar um
              perfil do utilizador.
            </p>
          </section>

          <section>
            <h2>Serviços externos</h2>
            <p>
              A utilização da pesquisa está sujeita à{" "}
              <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
                Política de Privacidade da Google
              </a>
              . O Web Push utiliza o serviço Push escolhido pelo browser. Em
              produção, a infraestrutura pode também recolher métricas
              técnicas agregadas para diagnosticar desempenho e falhas.
            </p>
          </section>

          <section>
            <h2>Contacto</h2>
            <p>
              Para questões sobre privacidade, escreve para{" "}
              <a href="mailto:pmcoelho406@gmail.com">pmcoelho406@gmail.com</a>.
            </p>
          </section>

          <Link className="legal-copy__back" href="/">Voltar ao MetroLiveTime</Link>
        </div>
      </section>
    </main>
  );
}
