# Motor gratuito × amostra da Brave nos mesmos cinco pares (23/10/2026)

Execução local, com fontes reais. Não houve publicação, mudança de produção, contato comercial, cadastro no Compass nem consulta paga nova. Os resultados da Brave são os da amostra de 22/10 (`AMOSTRA-BRAVE.md`), reaproveitados.

Resultados brutos e a lista nominal ficam só em `%LOCALAPPDATA%\eag-compass-comparacao\`, fora do Git, pelo mesmo motivo da amostra: o plano da Brave ainda não confirmou o direito de guardar resultados. Este relatório traz só método, números agregados e limitações. Nenhuma empresa foi aprovada; "compatível" significa candidata a qualificar.

## 1. Método

**Pares e perfil.** Café–Alemanha, Café–Itália, Açúcar–Chile, Milho–Espanha e Milho–Goiás.
- Brave: só a consulta de descoberta no idioma do país, um pedido de até 20 resultados por par (10 em Goiás). As consultas em inglês ficaram de fora, como na amostra.
- Motor gratuito: as fontes que o próprio Compass aplica ao país e à commodity (`src/sources-applicable.js`), com as mesmas regras:

| Par | Fontes gratuitas consultadas | Filtro |
|---|---|---|
| Café–Alemanha | Kaffeeverband (diretório de membros) + OpenStreetMap | Busca `Rohkaffee` e `Rösterei`; endereços fora da Alemanha descartados (3). Mapa: torrefação e produto café, país inteiro |
| Café–Itália | OpenStreetMap | Mesmas etiquetas de torrefação e produto café, país inteiro |
| Açúcar–Chile | OpenStreetMap | Etiquetas de confeitaria e produto açúcar/chocolate. A LENAA do SAG não se aplica: é registro de fabricantes de ração |
| Milho–Espanha | OpenStreetMap | Etiquetas de ração, amido e moagem, país inteiro |
| Milho–Goiás | Cadastro aberto do MAPA (SIPEAGRO, CSV de dados.agricultura.gov.br, CC-BY) + OpenStreetMap | Estabelecimentos ativos em GO com atividade "fabricante" e classe ração, concentrado, núcleo, suplemento ou alimento (regra do segmento "fábrica de ração"). Mapa: mesmas etiquetas do segmento, recorte pelo estado |

**Recorte de Goiás.** A Brave pesquisou "Goiás" e a rodada do Compass usa raio. Para comparar, as duas fontes gratuitas foram recortadas pelo estado inteiro.

**Banco.** Os adaptadores do Compass foram chamados diretamente, sem gravar nada. O banco de produção não foi tocado e nenhum banco local foi alterado.

**Mesma avaliação para os dois métodos.**
- Cada site foi aberto: a página inicial e até 3 páginas internas (Impressum, quem somos, contato).
- Foram 157 sites, em 114 s. Os 31 que não responderam tiveram uma segunda tentativa.
- O texto de cada site passou por regras fixas, sem LLM: país, identificador oficial, atividade, uso, compra, importação, Brasil e papel.
- Revisei os trechos que sustentam cada sinal em todas as candidatas da Brave e nas candidatas do gratuito com sinal de importação, compra ou Brasil.
- Candidata sem site, ou com site que não respondeu, fica "inconclusiva". Não é descartada.
- No café alemão, a palavra "Einkauf" das lojas virtuais gerava falso sinal de compra. Ali, compra só conta com trecho revisado.

**Empresa única.** Uma empresa por site verificado. Dois sites diferentes só foram unidos com o mesmo identificador oficial ou com vínculo publicado no próprio site. Nome parecido não bastou.
- Alemanha: duas fichas do mapa com o mesmo número de IVA viraram uma empresa, com duas unidades.
- Chile: dois sites da mesma indústria foram unidos porque o site da marca liga para o do grupo.
- Goiás: as cooperativas da Brave foram conciliadas com o SIPEAGRO pela razão social completa, pelo município e pelos dígitos visíveis do CNPJ. O CNPJ completo ainda não foi conferido na Receita.
- Unidades e relações por commodity ficaram preservadas.

**Níveis de evidência** (do mais fraco ao mais forte). Cada nível só conta com fonte. O que não foi comprovado fica como desconhecido.
1. Empresa identificada: site próprio ou registro oficial, no país do par.
2. Atividade compatível com o perfil comprador.
3. Uso da commodity declarado no site: torra de café verde, ração com milho, açúcar no portfólio.
4. Compra declarada pela própria empresa: importamos, compramos, "Einkauf des Rohkaffees", compra de grãos.
5. Importação do Brasil, separada em três graus:
   - comprovada: nenhum caso;
   - indício: o Brasil aparece entre as origens que a empresa diz importar ou negociar;
   - portfólio: vende café ou produto de origem Brasil, sem dizer que importa.

## 2. Resultados por par

Legenda das colunas:
- G = motor gratuito; B = Brave.
- "Únicas": empresas únicas, de qualquer nível.
- "Compatíveis só G" e "Compatíveis só B": candidatas compatíveis encontradas apenas por um dos métodos.
- "Inconcl." = inconclusivas; "Irrelev." = resultados irrelevantes ou fora do país ou estado.

### Café–Alemanha

| | Gratuito | Brave |
|---|---|---|
| Empresas únicas | 103 (50 do diretório + 58 do mapa, menos 5 repetidas) | 13 sites corporativos (de 20 resultados; 5 eram diretórios) |
| Presentes nos dois | 1 (compatível) | 1 |
| Compatíveis exclusivas | 66 | 6 |
| Inconclusivas | 33 (14 sem site; as demais sem resposta ou sem atividade e uso no texto) | 2 (site sem resposta) |
| Irrelevantes | 3 (logística, porto, máquinas) | 4 (loja/revista, agregador, fórum, referência) |
| Uso / compra / importação declarada | 63 / 21 / 9 | 7 / 3 / 3 |
| Brasil: indício / portfólio | 3 / 12 | 1 / 2 |
| Papéis entre as compatíveis | 55 consumidoras finais (torrefação), 11 traders, 1 cooperativa | 4 finais, 2 traders, 1 distribuidor (varejo de café verde) |
| Consultas e tempo | 2 buscas no diretório (5,5 s) + 1 no mapa (39,5 s) + 50 perfis do diretório (109 s) | 1 consulta (duração não registrada; pausa de 1,1 s no roteiro) |
| Custo | 0 | US$ 0,005 pelo preço de tabela, coberto pelo crédito mensal |

### Café–Itália

| | Gratuito | Brave |
|---|---|---|
| Empresas únicas | 23 | 9 sites corporativos (de 20 resultados; 8 diretórios e 1 fórum) |
| Presentes nos dois | 0 | 0 |
| Compatíveis exclusivas | 8 | 4 |
| Inconclusivas | 14 (9 sem site no mapa) | 3 (site sem resposta) |
| Irrelevantes | 1 (fabricante de moedores) | 2 (associação setorial, consultoria de exportação) |
| Uso / compra / importação declarada | 5 / 2 / 0 | 4 / 3 / 3 |
| Brasil: indício / portfólio | 0 / 5 | 3 / 0 |
| Papéis | 8 finais (torrefação) | 4 traders/importadores de café verde |
| Consultas e tempo | 1 consulta no mapa (34,5 s) | 1 consulta |
| Custo | 0 | US$ 0,005, coberto pelo crédito |

### Açúcar–Chile

| | Gratuito | Brave |
|---|---|---|
| Empresas únicas | 26 | 8 (de 20 resultados; 9 eram referências e bases pagas) |
| Presentes nos dois | 0 | 0 |
| Compatíveis exclusivas | 0 | 4 |
| Inconclusivas | 26: só 1 tinha site, e o domínio não existe; as demais são confeitarias e pastelarias do mapa, sem site | 1 (site recusou o acesso) |
| Irrelevantes | 0 | 3 (trader global fora do Chile, marketplace, legislação) |
| Uso / compra / importação declarada | 0 / 0 / 0 | 4 / 0 / 2 (importação genérica de alimentos) |
| Brasil | 0 | 0 (uma distribuidora declara açúcar da Guatemala) |
| Papéis | — | 1 indústria açucareira, 3 distribuidores/importadores |
| Consultas e tempo | 1 consulta no mapa (38,9 s) | 1 consulta |
| Custo | 0 | US$ 0,005, coberto pelo crédito |

### Milho–Espanha

| | Gratuito | Brave |
|---|---|---|
| Empresas únicas | 12 | 10 sites (de 20 resultados; 8 diretórios e 2 páginas do ministério) |
| Presentes nos dois | 0 | 0 |
| Compatíveis exclusivas | 4 | 3 |
| Inconclusivas | 8 (6 sem site; 1 loja de mascotes; 1 site sem texto) | 0 |
| Irrelevantes | 0 | 7 (2 fabricantes de equipamentos, 4 notícias, 1 ONG) |
| Uso / compra / importação declarada | 1 / 0 / 0 | 1 / 0 / 0 |
| Brasil | 0 | 0 |
| Papéis | 4 fábricas de ração | 1 fábrica, 2 cooperativas |
| Consultas e tempo | 1 consulta no mapa (41,4 s) | 1 consulta |
| Custo | 0 | US$ 0,005, coberto pelo crédito |

### Milho–Goiás

| | Gratuito | Brave |
|---|---|---|
| Empresas únicas | 294: 293 razões sociais no SIPEAGRO (299 estabelecimentos) + 1 ponto do mapa | 6 (de 10 resultados; 4 eram classificados) |
| Presentes nos dois | 3 (compatíveis; todas as cooperativas da Brave) | 3 |
| Compatíveis exclusivas | 278 (registro oficial de fabricante de ração, concentrado ou alimento) | 0 |
| Inconclusivas | 13: 12 só com núcleo, suplemento ou premix (baixa aderência); 1 ponto do mapa sem nome | 1 (site sem resposta) |
| Irrelevantes | 0 | 2 (cooperativa do Paraná, fabricante de equipamentos de Minas Gerais) |
| Uso / compra de milho declarados | 2 / 2, ambos das cooperativas comuns, conferidos no site | 2 / 2 |
| Papéis | 260 fabricantes, 21 cooperativas | 3 cooperativas |
| Consultas e tempo | 1 download do SIPEAGRO (2,2 s; 2,3 MB). Mapa: 2 tentativas; a 1ª falhou com HTTP 504 depois de 53 s, a 2ª respondeu em 44 s | 1 consulta |
| Custo | 0 | US$ 0,005, coberto pelo crédito |

**Goiás: sites do gratuito não abertos.** O registro do MAPA não traz site, por isso os 293 sites não foram abertos aqui. Uso de milho e compra dessas 293 são desconhecidos. A atividade vem do registro oficial, que é evidência mais forte que título e domínio.

### Resumo dos cinco pares

| | Gratuito | Brave |
|---|---|---|
| Consultas | 8 às fontes + 50 perfis do diretório + 1 download | 5 de descoberta (28 em toda a amostra de 22/10) |
| Candidatas compatíveis | 360 | 21 |
| Compatíveis exclusivas | 356 | 17 |
| Com compra declarada | 25 | 8 |
| Importação do Brasil comprovada | 0 | 0 |
| Indício de importação do Brasil | 3 | 4 |

**Custo da Brave.**
- Só as 5 consultas de descoberta: US$ 0,025. Isso dá cerca de US$ 0,0012 por candidata compatível e US$ 0,0015 por compatível exclusiva.
- Toda a amostra (28 consultas, US$ 0,14): cerca de US$ 0,018 por empresa com compra declarada.
- Custo por importador do Brasil comprovado: indefinido, porque nenhum método comprovou um.
- Nada foi pago em dinheiro: o uso coube no crédito mensal.

## 3. O que limita a comparação

- **Tamanho.** A Brave trouxe uma página de até 20 resultados por par. As fontes gratuitas trazem listas do país inteiro (o mapa até 500 pontos, o diretório e o registro completos). A comparação mede complementaridade, não cobertura total. Mais páginas da Brave custariam mais consultas e não foram feitas, porque esta etapa não autorizou gasto.
- **Perfil diferente em dois pares.**
  - Itália: a consulta da Brave pediu importadores e torrefações e trouxe só traders. O mapa só encontra torrefações.
  - Chile: a Brave pediu importador de açúcar e indústria de alimentos. O gratuito procura confeitaria, porque não tem registro de indústria de alimentos nem de importadores para o Chile.
  - Os dois motores olham partes diferentes da cadeia. Por isso, sobreposição zero não prova que um deles falhou.
- **Pares mais próximos.** Alemanha e Espanha usaram perfis mais parecidos. Em Goiás, a busca é a mesma: fábrica de ração.
- **Mapa sem site.** Muitas candidatas do mapa não têm site: 25 de 26 no Chile, 9 de 23 na Itália, 6 de 12 na Espanha. Elas ficam inconclusivas, o que penaliza o gratuito nesses países.
- **Sites que não responderam.** 31 de 157 na primeira tentativa. Sites montados por JavaScript também reduzem o texto lido. Esse efeito atinge os dois métodos.
- **Diretório alemão.** 26 dos 50 perfis do Kaffeeverband vieram sem texto. A classificação desses membros dependeu só do site.
- **Revisão manual.** As regras são fixas e foram aplicadas igualmente aos dois métodos. A revisão dos trechos cobriu todas as candidatas da Brave e, no gratuito, as que tinham sinal de compra, importação ou Brasil. As demais candidatas do gratuito ficaram só com as regras.
- **Nenhum dos métodos prova importação do Brasil.** Prova exige registro aduaneiro nominal ou declaração da empresa sobre o Brasil. "Brasil no portfólio" é indício de uso de café brasileiro, que pode ter sido comprado de um trader em Hamburgo ou Trieste.

## 4. Perfis públicos de pessoas já encontrados (sem consulta nova)

A amostra fez 18 buscas de pessoas, com 177 resultados:
- **12 buscas na primeira execução, pelo nome do domínio, com 120 resultados.** Já constava como inútil: praticamente nenhum perfil era da empresa.
- **6 buscas pelo nome exato da empresa, com 57 resultados, dos quais 32 eram perfis.**
  - Em 6 perfis o título cita a empresa: 2 no Chile, 0 na Itália e 4 na Alemanha.
  - Desses 6, 5 são da empresa certa. O outro é homônimo: uma unidade de mesmo nome em outro país, do mesmo grupo.
  - Cargo compatível com a compra da commodity do par, segundo o título: 1 (trader de café verde, Alemanha).
  - No Chile, um dos títulos é chefe de compras de outra divisão (nutrição animal), não do açúcar. O outro é gerente de supply chain, e a descrição fala de suprimento de projetos.
  - Vínculo e cargo confirmados por fonte independente: 1. Uma pessoa da Alemanha aparece no Impressum como diretor-gerente, o que confirma vínculo e cargo de gestão, mas não a função de compras.
  - Os outros 4 seguem só com o título do resultado de busca, que não traz data. Vínculo atual e cargo continuam a confirmar (R15.1).
- **Como foi feito:** nenhum login, mensagem ou automação do LinkedIn e nenhum e-mail deduzido. Os nomes das pessoas não constam deste relatório.

## 5. Conclusões

**Onde a Brave acrescentou empresas úteis.**
- **Café–Itália.** Trouxe 4 importadores e traders de café verde com site verificado, 3 deles com o Brasil entre as origens negociadas. O mapa não alcança esse elo; o gratuito trouxe só torrefações. É o caso mais forte para a Brave como fonte complementar.
- **Açúcar–Chile.** Foi o único método com candidatas compatíveis verificadas: 1 indústria e 3 distribuidores/importadores. O gratuito trouxe só pequenas confeitarias sem site.
- **Café–Alemanha e Milho–Espanha.** Acrescentou poucas: 6 na Alemanha (sobretudo pequenas torrefações e 1 grande trader) e 3 na Espanha (2 cooperativas). Na Alemanha é ganho marginal, porque o gratuito já trouxe 66 compatíveis, 11 delas traders. Na Espanha os dois métodos são pequenos e se complementam.

**Onde o gratuito bastou.**
- **Milho–Goiás.** O SIPEAGRO trouxe 281 fabricantes registradas. As 3 cooperativas compatíveis da Brave já estavam no registro. Nenhuma empresa nova.
- **Café–Alemanha.** O diretório e o mapa cobrem bem traders e torrefações.

**Onde os dois continuam insuficientes.**
- Prova de importação do Brasil: zero nos dois métodos.
- Compra declarada da commodity: zero no Chile e na Espanha.
- Uso de milho nas fábricas registradas em Goiás: o registro não diz qual grão usam.
- Grandes indústrias usuárias de açúcar no Chile, como bebidas e chocolate: nenhum dos dois as encontrou com site verificável.

**Custo.** O custo da Brave por candidata compatível é muito baixo: cerca de US$ 0,001 por consulta de descoberta. Mas candidata compatível não é comprador comprovado:
- com compra declarada: 8 das 21 candidatas da Brave;
- importação do Brasil comprovada: nenhuma, nos dois métodos.
Para importação, o gargalo é a fonte de prova, não a descoberta.

**Recomendação, sem decisão tomada.**
- Usar a Brave como fonte complementar para traders e importadores no exterior, no idioma do país. Os casos são Itália, Chile e, por extensão, países sem registro aberto de atividade.
- Não usá-la no Brasil quando houver registro oficial aplicável, como o SIPEAGRO para ração.
- A integração continua dependendo de dois pontos já registrados: o direito de guardar resultados e a autorização para o segredo e a publicação.

## 6. Mudanças de código

Nenhuma. A comparação usou os adaptadores existentes, chamados por roteiros temporários fora do repositório. Esses roteiros não ficaram no repositório porque contêm os sites revisados da Brave.
