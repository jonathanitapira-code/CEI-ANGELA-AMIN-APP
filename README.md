# App CEI Ângela Amin

Aplicativo web para a creche se comunicar com as famílias: chat por turma, cardápio diário e prestação de contas financeira.

## Funcionalidades

- **Login por número de telefone** (em vez de e-mail) + senha, com 9 papéis: Responsável (pai/mãe), Estagiária, Professora Regente, Professora Auxiliar, Cozinha, Diretora, Coordenadora Pedagógica, Secretária e Gestor. Contas de equipe (todas menos Responsável) exigem um "código da equipe" para evitar cadastros indevidos.

  ⚠️ Não é login por SMS/código de verificação — é telefone como identificador + senha, igual ao e-mail funcionava antes. Se no futuro você quiser verificação por SMS de verdade, é preciso contratar um serviço externo (ex: Twilio) e eu configuro a integração.
- **Mostrar/ocultar senha**: todo campo de senha do app (entrar, cadastrar e redefinir senha de outra pessoa) tem um ícone de olhinho (👁️) do lado do campo — clicando nele, dá pra ver a senha digitada em texto normal, em vez dos pontinhos, pra conferir se digitou certo antes de enviar.
- **Foto de perfil**: cada pessoa pode colocar sua foto clicando no próprio nome/avatar no topo do app. Aparece no chat, nas conversas privadas e na lista "Quem é quem". Sem foto, aparece um círculo colorido com a inicial do nome.
- **Turmas criadas, editadas e excluídas pelo Gestor e pela Direção** (Diretora, Coordenadora Pedagógica, Secretária) — as demais pessoas não veem essas opções. Quem cria a turma gera o link de convite (`/?invite=CODIGO`) para os responsáveis entrarem; um ícone ✏️ no card da turma permite renomear, e um ícone 🗑 permite **excluir a turma definitivamente** (some tudo: mensagens, fotos/PDFs anexados e a lista de participantes — pede confirmação antes, pois não tem como desfazer).
- **Gerenciar quem está na turma**: o Gestor, a Coordenadora Pedagógica, ou a Professora Regente daquela turma específica podem adicionar uma pessoa já cadastrada diretamente (sem precisar do link) ou remover alguém, pela tela "Quem é quem".
- **Um responsável pode estar em mais de uma turma** (ex: irmãos em turmas diferentes) — isso já funcionava, sem precisar de nenhuma mudança.
- **Gestor tem acesso total**: enxerga e pode entrar em qualquer turma da creche mesmo sem ter sido adicionado nela, e passa em qualquer checagem de permissão do sistema — é o único cargo com esse acesso irrestrito.
- **Identificação de quem é quem**: dentro de cada turma há uma lista "Quem é quem" mostrando cada participante, seu papel (badge colorido) e, no caso dos responsáveis, o nome da criança.
- **Chat em tempo real por turma** (Socket.IO): mensagens de texto, com nome, papel e horário de quem enviou.
- **Fotos e PDFs no chat, sem download fácil**: os arquivos são servidos apenas para membros da turma, sempre "inline" (nunca como anexo/download). Imagens abrem em um visualizador dentro do app; PDFs são renderizados página a página em `<canvas>` via PDF.js, sem usar o leitor nativo do navegador (que teria botão de salvar). O menu de clique-direito é bloqueado nas imagens/PDFs.

  ⚠️ **Importante**: isso reduz bastante a facilidade de salvar os arquivos, mas nenhum app web consegue impedir 100% um print/captura de tela. Trate como uma barreira razoável, não como criptografia militar.
- **Mensagens privadas**: responsáveis podem abrir uma conversa 1:1 com as professoras/estagiária da turma do filho e com qualquer pessoa da direção. **Nunca é permitida conversa privada entre dois responsáveis.** A equipe também pode conversar livremente entre si. Suporta foto/PDF igual ao chat da turma (visualização dentro do app, sem download).
- **Apagar mensagens na turma**: qualquer pessoa pode apagar a própria mensagem; a professora regente e qualquer pessoa da direção também podem apagar mensagens enviadas por outras pessoas no chat da turma (fica registrado "Mensagem removida por Fulana"). Nas conversas privadas, só quem enviou pode apagar a própria mensagem.
- **Editar mensagem enviada no chat da turma**: Professora Regente, Professora Auxiliar, Estagiária e qualquer pessoa da Direção podem clicar no ícone ✏️ na própria mensagem para corrigi-la (aparece um "(editado)" do lado do horário, pra ficar claro que o texto mudou). Responsável e Cozinha não têm essa opção. Não tem limite de tempo nem histórico das versões antigas.
- **Fixar mensagem no chat da turma**: Professora Regente e qualquer pessoa da Direção podem clicar no ícone 📌 numa mensagem para fixá-la (aparece um aviso "📌 Fixado por Fulana" nela). Mensagem fixada **não é apagada pela limpeza automática de 5 dias** — só some se quem a enviou apagar manualmente (ícone 🗑, como já funcionava). Clicar em 📍 desfixa.
- **Cardápio diário**: cozinha, professoras (regente/auxiliar/estagiária) ou direção registram o que foi oferecido em cada refeição (Café da Manhã, Almoço, Café da Tarde, Lanche Final) por data. Todos podem consultar por dia.
- **Financeiro: só o saldo aparece de cara**: a aba "Financeiro" agora mostra só o **saldo geral** e uma lista dos meses com lançamento; clicar num mês abre o detalhe (receitas, despesas e a lista de lançamentos daquele mês). Diretora, Gestor e Secretária lançam; qualquer pessoa logada pode visualizar (transparência com as famílias); só Diretora e Gestor podem excluir lançamentos.
- **Despesa parcelada (crediário)**: ao lançar uma despesa, dá pra marcar "Despesa parcelada (crediário)" e informar o valor total, o número de parcelas e a data de vencimento da 1ª — o app cria uma parcela por mês automaticamente (mesmo valor em cada uma, com o arredondamento de centavos ficando na última). **Cada parcela só entra no saldo/relatório depois de "quitada"**: isso acontece sozinho quando a data da parcela chega, ou antes disso se Diretora/Gestor/Secretária clicar em "quitar agora" na lista de "Despesas parceladas a vencer" (que aparece no topo da aba Financeiro enquanto houver parcela pendente).
- **Logo da creche** no topo do app e na tela de login — usando a arte original que você enviou (recortada e otimizada para web).
- **Instalar como aplicativo no celular (PWA)**: o app pode ser adicionado à tela inicial do Android/iPhone e abrir em tela cheia, como um app "de verdade" — sem precisar de loja de aplicativos. Veja a seção "📲 Instalar como aplicativo no celular" abaixo.
- **Esqueceu a senha? Redefinir senha**: como o login é por telefone (sem e-mail/SMS cadastrado), não existe um link automático de "recuperar senha" por enquanto. Na tela de login há um botão "Esqueceu sua senha?" explicando isso. A redefinição é feita por alguém da Direção (Diretora, Coordenadora Pedagógica, Secretária) ou pelo Gestor, direto no app, na aba **"Usuários"**: buscar a pessoa pelo nome/telefone, clicar em "Redefinir senha", definir uma senha temporária e avisar essa pessoa diretamente (telefone, WhatsApp, pessoalmente).
- **Corrigir cadastro errado / excluir usuário**: na mesma aba "Usuários", Direção e Gestor também podem clicar em **"Alterar papel"** (útil quando alguém marcou "Responsável" mas na verdade é da equipe, ou vice-versa) ou em **"Excluir"** (a pessoa sai de todas as turmas e não consegue mais entrar no app; o histórico de mensagens/cardápio/financeiro que ela já registrou continua aparecendo normalmente para os outros, e o número de telefone dela fica livre para um cadastro novo). Ninguém consegue alterar/excluir a própria conta por essa tela.
- **Notificação de mensagem recebida (push)**: cada pessoa pode clicar em "🔔 Notificações" no topo do app para autorizar avisos, mesmo com o app fechado (funciona pra turma e pra conversa privada). Veja a seção "🔔 Notificações push" abaixo — precisa de uma configuração extra no Render pra funcionar.
- **Mensagens não lidas e "visto por"**: cada turma e cada conversa privada mostra um número vermelho com a quantidade de mensagens não lidas (some assim que a pessoa abre o chat). Em toda mensagem que você mesmo enviou, aparece embaixo quem já viu — na turma mostra os nomes ("Visto por Fulana, Beltrana"), na conversa privada mostra só "Visto" quando a outra pessoa já leu. Atualiza sozinho, sem precisar atualizar a página.
- **Busca na tela de "Nova conversa"**: ao abrir uma conversa privada nova, dá pra digitar o nome da pessoa para filtrar a lista de contatos, em vez de rolar tudo.
- **Botão "Participantes"**: dentro do chat da turma, o antigo botão "Quem é quem" agora se chama "Participantes" (mesma função: ver quem está na turma e, se você tiver permissão, adicionar/remover pessoas).
- **Excluir conversa privada**: na aba "Mensagens", cada conversa tem um ícone 🗑 para excluí-la — some só da sua lista; a outra pessoa continua vendo a conversa normalmente. Se ela mandar uma mensagem nova depois, a conversa reaparece pra você (só com as mensagens novas, as antigas continuam escondidas).
- **Apagar mensagem privada só para mim**: dentro de uma conversa privada, toda mensagem tem um ícone 🙈 "Apagar somente para mim" — funciona em qualquer mensagem (sua ou da outra pessoa) e some só da sua tela. É diferente do 🗑 "Apagar para todos", que continua existindo só nas suas próprias mensagens e apaga pra ambos.
- **Calendário escolar**: nova aba "Calendário" com uma visão de mês. Fins de semana e feriados nacionais (Carnaval, Sexta-feira Santa, Tiradentes, Corpus Christi, Independência, etc.) aparecem destacados automaticamente, calculados certinho ano a ano — inclusive o feriado municipal de **8 de dezembro** (Nossa Senhora da Conceição, padroeira de Imbituba). Diretora, Secretária e Estagiária/Professoras só visualizam; **somente Gestor e Coordenadora Pedagógica podem adicionar, editar ou excluir eventos** (reunião de pais, festa da família, arraiá cultural, entrega de portfólios etc.) clicando em qualquer dia do calendário.
- **Dia sem aula no calendário**: ao criar/editar um evento (Gestor e Coordenadora Pedagógica), dá pra marcar **"Dia sem aula"** e escolher **todas as turmas ou uma turma específica**. O dia fica em **laranja** no calendário, e embaixo do calendário aparece a legenda **"Neste mês"** com tudo do mês, ex: "21/10 - Não haverá aula (Turma: Infantil 3 B)". Quem é de outra turma não vê o aviso de uma turma que não é a dela.
- **Escolher mais de uma turma (recados e calendário)**: ao criar um recado ("Turmas específicas") ou um evento/dia sem aula no calendário, aparece uma lista de turmas com caixinhas — dá para marcar quantas quiser, e tem o botão "Selecionar todas". No calendário, nenhuma turma marcada = vale para todas. Recados e eventos antigos (de uma turma só) continuam funcionando normalmente.
- **Numerinho de notificação nas abas**: nas abas do topo (Turmas, Mensagens, Cardápio, Calendário, Recados, Enquetes, Sala Colônia) aparece uma bolinha vermelha com o número de novidades — mensagens não lidas, itens novos no cardápio, eventos novos no calendário, recados/enquetes pendentes e pedidos de sala aguardando. Cardápio e Calendário zeram assim que a pessoa abre a aba. Atualiza sozinho (ao vivo e a cada 1 minuto).
- **Editar item do cardápio**: além de Diretora/Coordenadora Pedagógica/Gestor (que já podiam remover qualquer item), agora **Cozinha, Secretária e Coordenadora Pedagógica** também podem clicar em "editar" em qualquer item do cardápio (mesmo criado por outra pessoa) para corrigir data, refeição ou descrição, sem precisar excluir e recriar.
- **Encaminhar recado para outras turmas**: toda mensagem de texto no chat da turma tem um botão ↪️ "Encaminhar" visível para Professora Regente, Secretária, Coordenadora Pedagógica, Diretora e Gestor. Ao clicar, a pessoa escolhe uma, várias ou todas as outras turmas da creche (tem um botão "Selecionar todas") e o recado aparece no chat de cada turma escolhida, com uma legenda avisando de qual turma e de quem é a mensagem original (ex: secretária avisa algo na turma Infantil 1 e encaminha o mesmo recado para todas as outras turmas de uma vez, sem reescrever). Só funciona com mensagens de texto (anexos não podem ser encaminhados por aqui).
- **Responder mensagem na turma**: toda mensagem no chat da turma tem um botão ↩️ "Responder" — a mensagem nova aparece com uma citação da original acima dela (nome de quem escreveu + um resuminho do texto), igual a apps de mensagem comuns. Há um botão para cancelar a resposta antes de enviar.
- **Enquete: agora tem dois jeitos de criar, cada um com sua função**:
  - **Enquete dentro do chat da turma (📊 Enquete)**: voltou o botão "📊 Enquete" no topo do chat de cada turma, visível para Professora Regente, Professora Auxiliar, Estagiária e Direção/Gestor. A professora que já está ali dentro cria a pergunta (até 8 opções) sem precisar escolher turma nenhuma — é só pra aquela turma mesmo, aparece direto no chat, e todo mundo pode votar e **trocar o voto** quando quiser (não é obrigatório votar, é só uma consulta rápida do dia a dia).
  - **Enquete avulsa (aba "Enquetes")**: continua existindo, mas agora é **só para Direção e Gestor** (Diretora, Coordenadora Pedagógica, Secretária, Gestor) — porque essa é a que escolhe entre enviar para **todo mundo** ou só para **uma turma específica** da creche toda, e por isso precisa da lista completa de turmas. Funciona igual a um recado: aparece em tela cheia assim que a pessoa abre o app e só some depois que ela **vota** (voto vale como confirmação, não dá pra trocar depois). Quem criou acompanha em tempo real quantos votos cada opção tem e quem ainda falta votar.
- **Reagir às mensagens da turma (👍 e ❤️)**: toda mensagem no chat da turma tem dois botões embaixo, 👍 e ❤️. Qualquer pessoa da turma pode reagir (inclusive na própria mensagem); clicar de novo no mesmo emoji remove a reação, clicar no outro troca. O contador aparece ao lado do emoji e, passando o mouse/tocando e segurando, mostra o nome de quem reagiu — atualiza em tempo real na tela de todo mundo que estiver com o chat aberto.
- **Mensagens da turma somem depois de 5 dias**: todo texto/foto/PDF enviado no chat de uma turma é apagado **definitivamente** (banco de dados e arquivo no disco) 5 dias depois de enviado — é o que mantém o aplicativo leve e sem ocupar espaço demais no Render. Veja a seção "🗑️ Retenção de mensagens" abaixo para todos os detalhes.
- **Conversas privadas expiram para o responsável em 5 dias**: numa conversa 1:1 entre um responsável e alguém da equipe, o responsável deixa de enxergar mensagens com mais de 5 dias (como se tivessem sido apagadas da tela dele). A pessoa da equipe do outro lado continua vendo normalmente, e a mensagem **não é apagada do banco** — a Direção (Diretora, Coordenadora Pedagógica, Secretária, Gestor) sempre pode consultar qualquer conversa, mesmo essas mais antigas, pela nova aba **"Auditoria"**.
- **Aba "Auditoria" (Direção/Gestor)**: lista todas as conversas privadas da creche, mesmo as que a Direção não participa, com busca por nome. Ao abrir uma, mostra o histórico completo (inclusive mensagens já expiradas para o responsável) em modo somente leitura — não dá para responder por ali.
- **Recados com ciência obrigatória**: na nova aba **"Recados"**, Diretora/Coordenadora Pedagógica/Secretária/Gestor podem escrever um aviso e escolher enviar para **todo mundo** ou só para **uma turma específica**. O recado aparece em tela cheia assim que a pessoa abre o aplicativo (ou na hora, se ela já estiver com o app aberto) e só some depois que ela clica em **"Dar ciência"** — não dá pra usar o app sem confirmar antes. Quem criou o recado acompanha, em tempo real, uma lista de quem já confirmou e quem ainda falta, e pode cancelar o recado a qualquer momento (quem ainda não viu deixa de receber).

  📎 **O recado pode ser só texto, só uma imagem/PDF (um banner, cartaz ou comunicado escaneado), ou os dois juntos.** A imagem aparece direto na tela do recado; o PDF vira um botão que abre no visualizador do próprio app (mesma proteção contra download fácil usada no chat).
- **Reserva da sala de reunião da Colônia de Pescadores Z-13**: na tela de login, embaixo do botão "Entrar", tem um botão **"Colônia de Pescadores Z-13"** que abre uma tela separada, **sem precisar de conta no app** (pensada para qualquer pessoa da Colônia, não só quem já usa o app da creche). Veja a seção "🏛️ Reserva da sala — Colônia de Pescadores Z-13" abaixo para todos os detalhes.

## 🗑️ Retenção de mensagens (o app fica mais leve sozinho)

Para o aplicativo não crescer sem parar no disco do Render (o que custaria mais caro com o tempo), duas regras de "validade" foram criadas:

- **Chat de turma — 5 dias**: toda mensagem (texto, foto ou PDF) enviada no chat de uma turma é **apagada para sempre** 5 dias depois de enviada — o texto some do banco de dados e o arquivo da foto/PDF é apagado do disco. Isso roda sozinho a cada hora, sem precisar de nenhuma ação manual. Se alguém estiver com o chat aberto na hora exata em que uma mensagem "vence", ela simplesmente some da tela ao vivo.
- **Conversa privada — 5 dias só para o responsável**: como explicado acima, o texto continua guardado no banco (para a pessoa da equipe do outro lado e para a Direção/auditoria), só o responsável para de vê-lo depois de 5 dias.
- Enquetes e respostas ("citações") ligadas a uma mensagem de turma que expirou também são removidas junto, para não deixar nada "solto" ocupando espaço.

⚠️ **Isso é definitivo para o chat de turma** — depois de 5 dias não tem como recuperar aquela mensagem/foto/PDF, nem eu consigo trazer de volta. Se sua creche precisa guardar esse histórico por mais tempo (ex: para prestação de contas ou registro pedagógico), me avise que ajusto o prazo (ou desligo essa limpeza automática) facilmente no código (`server.js`, constantes `TURMA_MESSAGE_LIFETIME_DAYS` e `DM_MESSAGE_LIFETIME_DAYS`, ambas em 5 dias hoje).

## 🏛️ Reserva da sala — Colônia de Pescadores Z-13

Fica acessível pelo botão **"Colônia de Pescadores Z-13"**, na tela de login, embaixo do botão "Entrar" — abre uma tela separada, **sem precisar entrar com telefone/senha**, porque quem usa a sala de reunião nem sempre é alguém que já tem conta no app da creche (pode ser outro membro da Colônia de Pescadores).

**Quem solicita (tela pública, sem login):**
- Preenche: seu nome, telefone para contato (opcional), para qual entidade/grupo é a reserva, se é **empréstimo** (sem custo) ou **aluguel**, data de início e fim, horário de início e fim.
- Pode marcar **"Repetir semanalmente"** e escolher até quando (ex: pedir a sala todos os sábados até o fim do ano) — o app gera um pedido para cada sábado automaticamente, até um limite de 52 datas de uma vez.
- Depois de enviar, o pedido fica **pendente**, esperando autorização. Na mesma tela, mais abaixo, aparece a lista **"Datas já reservadas"** — só mostra o que já foi confirmado, separado por mês, para a pessoa conferir antes de pedir uma data que já está ocupada.
- O app já bloqueia de cara qualquer pedido que bata exatamente em cima de uma reserva **já confirmada** na mesma data/horário (retorna um aviso explicando qual reserva já existe ali). Pedidos ainda pendentes de outras pessoas não bloqueiam uns aos outros — quem decide qual fica é a Direção, na hora de confirmar.

**Quem autoriza (dentro do app, logado):** Diretora, Coordenadora Pedagógica, Secretária e Gestor têm uma aba nova, **"Sala Colônia Z-13"**, com três listas:
- **Pendentes**: cada pedido tem os botões "Confirmar" e "Rejeitar". Pedidos feitos com "Repetir semanalmente" aparecem agrupados, com botões extras "Confirmar todas"/"Rejeitar todas" para decidir a recorrência inteira de uma vez (ou pedido por pedido, se preferir).
- **Confirmadas (por mês)**: mostra tudo que já foi autorizado, com um botão "Cancelar" (útil se a sala ficar indisponível por algum motivo depois de já confirmada — libera a data de novo).
- **Histórico**: pedidos rejeitados ou cancelados, para consulta.
- Assim que chega um pedido novo, quem tiver notificação push ativada recebe um aviso (igual às notificações de mensagem).

⚠️ Como a tela de solicitação é pública (sem login), qualquer pessoa com o link do app pode enviar um pedido — isso é intencional, para não exigir cadastro de quem só usa a sala de vez em quando. A parte de **autorizar** (confirmar/rejeitar/cancelar) continua restrita à Direção/Gestor.

## 📶 Bandwidth (diferente de espaço em disco)

O plano do Render tem dois limites separados: **espaço em disco** (quanto fica guardado, veja a seção acima) e **bandwidth** (quantos dados são baixados por mês, toda vez que alguém abre uma foto/PDF/página). O plano Hobby inclui 5 GB de bandwidth por mês; passando disso, o Render cobra automaticamente. Esse número reseta todo início de mês.

Duas mudanças reduzem bastante esse consumo:

- **Fotos são comprimidas automaticamente ao enviar**: toda foto enviada no chat da turma, em conversa privada ou num recado é redimensionada (no máximo 1600px no lado maior) e recomprimida antes de ser guardada — sem perda visível numa tela de celular/computador, mas ocupando bem menos espaço e bandwidth por foto. PDFs e GIFs animados não são mexidos. Isso depende do pacote `sharp` (já incluído no `package.json`); se por algum motivo ele não instalar no servidor, o app continua funcionando normalmente, só sem comprimir.
- **Fotos e PDFs agora ficam em cache no navegador de cada pessoa por até 7 dias**: antes, toda vez que alguém reabria a mesma foto/PDF (ex: rolando o chat de novo), o arquivo inteiro era baixado de novo do servidor. Agora o navegador guarda uma cópia local depois da primeira vez. Isso **não** afeta a proteção contra download: continua sem botão de "salvar como" e sem menu de clique-direito nas imagens/PDFs — só evita rebaixar o mesmo arquivo à toa.

## 📲 Instalar como aplicativo no celular

**Android (Chrome):** ao abrir o site, aparece um botão **"📲 Instalar app no celular"** na tela de login (ou **"📲 Instalar"** no topo, depois de logado). É só tocar nele e confirmar. O ícone aparece na tela inicial do celular igual a qualquer outro app.

**iPhone/iPad (Safari):** o iOS não permite esse botão automático — aparece uma faixa azul explicando o passo manual: toque no ícone de **Compartilhar** (o quadrado com a seta pra cima, na barra do Safari) e depois em **"Adicionar à Tela de Início"**.

Depois de instalado, o app abre sem a barra de endereço do navegador, com o ícone e nome "CEI Ângela Amin". Por baixo dos panos ele continua sendo o mesmo site — os dados (mensagens, financeiro, etc.) sempre vêm direto do servidor, nada fica "preso" desatualizado no celular. Só os arquivos que não mudam (visual do app) ficam guardados para abrir mais rápido e funcionar minimamente offline.

⚠️ Sempre que eu enviar uma atualização de código depois desta, o celular das pessoas vai puxar a versão nova sozinho na próxima vez que abrirem o app com internet — não precisa desinstalar/reinstalar.

## 🔔 Notificações push (aviso de mensagem recebida)

Cada pessoa pode clicar no botão **"🔔 Notificações"** no topo do app para autorizar avisos — funciona tanto para o chat da turma quanto para conversas privadas, e chega mesmo com o app fechado (celular ou computador). É gratuito, não precisa contratar nenhum serviço (usa o protocolo padrão Web Push dos navegadores).

**Duas regrinhas importantes:**
- No **iPhone**, só funciona se o app estiver instalado na tela de início (iOS 16.4 ou mais novo) — não funciona dentro de uma aba comum do Safari.
- Quem está com a conversa aberta na tela naquele momento não recebe a notificação (já está vendo a mensagem chegar ao vivo).

**Para ativar no servidor** (só funciona depois disso — sem essa configuração, o botão aparece mas mostra um aviso de que ainda não está disponível): no painel do Render, vá em **Environment → Edit → Add variable** e adicione estas 3 variáveis exatamente como estão aqui (já geradas, prontas para usar):

| Key | Value |
|---|---|
| `VAPID_PUBLIC_KEY` | `BNBfhNqxz3MkZ4akUXSSGJ9mseFg_S3EZBNrOHIFeHxOxYuUZBSAUgYPNtta1RwuZHwxRMaVjInhgKKxMsHn87o` |
| `VAPID_PRIVATE_KEY` | `jbPgMoAtUi0RI4aWBwG0vQ6aRw_hhs6AtOgd5iL89ZA` |
| `VAPID_SUBJECT` | `mailto:jonathanitapira@gmail.com` |

⚠️ A `VAPID_PRIVATE_KEY` é uma chave secreta (como uma senha) — não compartilhe publicamente. Depois de adicionar as 3, clique em "Save, rebuild, and deploy".

## ⚠️ Sobre esta atualização especificamente

O jeito de fazer login mudou de e-mail para telefone, e algumas colunas novas foram adicionadas (foto de perfil, etc). Por isso o banco de dados passou a usar um arquivo novo (`creche_v2.db` em vez de `creche.db`). **Mesmo com o disco persistente configurado, essa atualização específica vai fazer todo mundo precisar se cadastrar de novo uma última vez** — depois disso, com o disco persistente, os dados ficam salvos normalmente nas próximas atualizações (contanto que eu não mude a estrutura das tabelas de novo).

**Sobre a atualização de "excluir/alterar papel de usuário"**: essa aqui adiciona uma coluna nova (`active`) na tabela de usuários, mas de um jeito seguro que **não apaga nem exige recadastro de ninguém** — o próprio código detecta se a coluna já existe e adiciona sem mexer nos dados existentes.

**Sobre a atualização de "notificações push"**: essa aqui só adiciona uma tabela nova (`push_subscriptions`) para guardar quem autorizou notificação — também **não apaga nem exige recadastro de ninguém**. Sem as 3 variáveis de ambiente novas (veja a seção acima), o app funciona normalmente, só sem o botão de notificação funcionando.

**Sobre a atualização de "não lidas e visto por"**: essa aqui adiciona duas tabelas novas (`turma_message_reads`, `conversation_message_reads`) para guardar até onde cada pessoa já leu — também **não apaga nem exige recadastro de ninguém**.

**Sobre a atualização do calendário escolar**: adiciona uma tabela nova (`calendar_events`) — também **não apaga nem exige recadastro de ninguém**.

**Sobre a atualização de "excluir conversa" e "apagar só para mim"**: adiciona uma tabela nova (`dm_message_hidden`) — também **não apaga nem exige recadastro de ninguém**.

**Sobre a atualização de "editar cardápio", "encaminhar", "responder" e "enquete"**: adiciona duas colunas novas na tabela de mensagens (`reply_to_message_id`, `poll_id`) e três tabelas novas (`polls`, `poll_options`, `poll_votes`) — também **não apaga nem exige recadastro de ninguém**.

**Sobre a atualização de "editar/excluir turma", "retenção de mensagens", "auditoria" e "recados"**: adiciona duas tabelas novas (`announcements`, já com as colunas do anexo de imagem/PDF, e `announcement_acks`) — também **não apaga nem exige recadastro de ninguém**. A limpeza automática de mensagens de turma com mais de 5 dias começa a rodar a partir do primeiro deploy desta versão (ela também apaga, aos poucos, qualquer mensagem de turma que já tinha mais de 5 dias antes da atualização).

**Sobre a atualização de "reagir com 👍/❤️"**: adiciona uma tabela nova (`message_reactions`) — também **não apaga nem exige recadastro de ninguém**.

**Sobre a atualização de "bandwidth"**: adiciona uma dependência nova no `package.json` (`sharp`, usada para comprimir fotos) — o Render instala ela sozinho no próximo deploy, não precisa fazer nada manualmente. Não mexe em nenhuma tabela do banco.

**Sobre a atualização de "financeiro só com saldo", "parcelas", "editar mensagem", "enquete como recado" e "fixar mensagem"**: adiciona quatro colunas novas na tabela `financeiro` (`parcela_total`, `parcela_numero`, `parcela_grupo`, `quitado_em`), três colunas novas na tabela `messages` (`edited_at`, `pinned_at`, `pinned_by`) e três tabelas novas (`enquetes`, `enquete_options`, `enquete_votes`) — também **não apaga nem exige recadastro de ninguém**, e nenhum lançamento/mensagem existente muda de comportamento (só passam a contar com os campos novos, vazios). A opção de criar enquete de dentro do chat da turma foi removida; qualquer enquete de chat que já existisse continua funcionando (aparecendo e recebendo voto) até sumir sozinha na limpeza automática de 5 dias.

**Sobre a atualização de "mostrar/ocultar senha" e "enquete dentro da turma de volta"**: essa não muda nenhuma tabela do banco, só ajusta permissões e telas — **não apaga nem exige recadastro de ninguém**.

**Sobre a atualização de "dia sem aula" e "numerinho nas abas"**: adiciona duas colunas novas na tabela `calendar_events` (`no_class`, `turma_id`) de forma segura — **não apaga nem exige recadastro de ninguém**; eventos antigos continuam iguais (valem para todas as turmas).

**Sobre a atualização de "várias turmas"**: adiciona duas tabelas novas (`announcement_turmas`, `calendar_event_turmas`) — **não apaga nem exige recadastro de ninguém**.

**Sobre a atualização de "reserva da sala — Colônia de Pescadores Z-13"**: adiciona uma tabela nova (`sala_reservas`) — também **não apaga nem exige recadastro de ninguém**. Não afeta nenhuma outra funcionalidade do app.

## Como rodar localmente

Pré-requisitos: [Node.js](https://nodejs.org) versão 18 ou mais recente.

```bash
npm install
npm start
```

Acesse **http://localhost:3000**.

Na primeira vez, crie sua conta como **"Gestor"** (é quem cria as turmas agora) usando o código da equipe padrão:

```
creche2026
```

**Troque esse código antes de usar de verdade**, definindo a variável de ambiente `STAFF_CODE` (veja abaixo).

## Variáveis de ambiente (opcionais)

| Variável         | Para quê serve                                   | Padrão                          |
|------------------|---------------------------------------------------|----------------------------------|
| `PORT`           | Porta do servidor                                  | `3000`                           |
| `SESSION_SECRET` | Chave usada para assinar o cookie de sessão        | valor de exemplo — **troque!**   |
| `STAFF_CODE`     | Código que toda a equipe (não-responsáveis) usa para se cadastrar | `creche2026` — **troque!** |

Exemplo:
```bash
PORT=3000 SESSION_SECRET="uma-chave-bem-aleatoria" STAFF_CODE="minha-creche-2026" npm start
```

## Como disponibilizar para as famílias (fora do seu computador)

Hoje o app roda como um servidor único (Node + SQLite). Para pais e professores acessarem de casa/celular, ele precisa estar hospedado em algum lugar acessível pela internet. Algumas opções simples e de baixo custo:

1. **Render.com / Railway.app** — conecte este código a um repositório Git, escolha "Web Service" Node, defina as variáveis de ambiente acima, e pronto: você recebe uma URL pública (ex.: `https://cei-angela-amin.onrender.com`).
2. **Um VPS simples** (ex.: uma máquina pequena na DigitalOcean/Hetzner) rodando `npm start` com um gerenciador de processos como `pm2`, atrás de um proxy HTTPS (Nginx + Let's Encrypt).
3. Para testes internos na mesma rede Wi-Fi da creche, dá pra rodar localmente e acessar pelo IP da máquina (ex. `http://192.168.0.10:3000`) — mas isso não funciona fora da rede.

O `server.js` já vem configurado para funcionar certo atrás de HTTPS (Render, por exemplo) sem precisar editar nada.

## Deixando os dados salvos de verdade (plano pago + disco persistente)

No plano gratuito do Render, o banco de dados e as fotos do chat somem a cada novo deploy ou reinício. Para isso não acontecer mais, o caminho mais barato é:

1. No Render, vá no seu serviço → **Settings** → **Instance Type** → mude de **Free** para **Starter** (US$7/mês). Vai pedir para cadastrar um cartão em **Billing**, se ainda não tiver.
2. Ainda no serviço, vá em **Disk** (no menu lateral) → **Add Disk**.
   - Name: `creche-data`
   - Mount Path: `/var/data`
   - Size: 1 GB já é suficiente para começar (US$0,25/mês; dá para aumentar depois se precisar de mais espaço para fotos).
3. Em **Environment**, adicione a variável `DISK_MOUNT_PATH` com o valor `/var/data` (tem que ser exatamente igual ao Mount Path do passo 2).
4. Suba o `server.js` atualizado (a versão mais recente já sabe usar essa variável para guardar os dados dentro do disco).
5. Espere o deploy terminar. A partir daí, cadastros, turmas, conversas, cardápio e financeiro **não são mais apagados** em deploys/reinícios futuros.

Custo total desse caminho: **US$7/mês (Starter) + US$0,25/mês (1 GB de disco) ≈ US$7,25/mês**, cobrado proporcional ao tempo de uso pelo Render.

## Estrutura dos arquivos

Como o projeto foi criado dentro de uma pasta de saída sem subpastas, todos os arquivos ficam juntos na raiz:

- `server.js` — todo o backend (Express + Socket.IO + SQLite + rotas).
- `index.html`, `style.css`, `app.js` — o front-end (uma única página).
- `logo.png` — logotipo completo (ícone + nome), usado na tela de login.
- `logo-icon.png` — só o ícone circular, usado no topo do app e como ícone do site.
- `icon-192.png`, `icon-512.png`, `icon-apple-180.png` — ícones em tamanhos exigidos para instalar o app como PWA (Android/iOS).
- `manifest.json` — arquivo de configuração do PWA (nome, cor, ícones).
- `sw.js` — service worker: permite instalar o app e guarda em cache os arquivos que não mudam (nunca guarda mensagens, financeiro ou anexos, sempre buscados do servidor).
- `package.json` — dependências do projeto.
- `data/` e `uploads/` — criadas automaticamente ao rodar (banco SQLite e arquivos enviados no chat). **Não vá para o Git** — já é comum ignorá-las (veja abaixo).

Se quiser organizar em pastas (`server/`, `public/`) no seu computador, sinta-se à vontade — o código não depende de nomes de pasta específicos, só do `require`/caminhos usados hoje.

Sugestão de `.gitignore` caso publique num repositório:
```
node_modules/
data/
uploads/
```

## Sobre o logo

`logo.png` e `logo-icon.png` foram recortados diretamente do arquivo original que você enviou (`03 logotipo_vertical_com_fundo.png`), então é exatamente a sua arte — só redimensionada/otimizada para carregar rápido no navegador.

## Papéis e permissões (resumo)

| Ação | Responsável | Estagiária | Prof. Regente | Prof. Auxiliar | Cozinha | Diretora | Coord. Pedagógica | Secretária | Gestor |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Entrar em turma pelo link       | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Criar / renomear / excluir turma | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Adicionar/remover pessoa de uma turma (sem link) | ❌ | ❌ | ✅ (só nas turmas em que ela está) | ❌ | ❌ | ❌ | ✅ (qualquer turma) | ❌ | ✅ (qualquer turma) |
| Ver/entrar em qualquer turma mesmo sem ser membro | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| Enviar mensagens/fotos/PDF no chat | ✅ | ✅ (se estiver na turma) | ✅ | ✅ | ✅ (se estiver na turma) | ✅ | ✅ | ✅ (se estiver na turma) | ✅ |
| Publicar cardápio               | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ |
| Ver cardápio                    | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Remover item do cardápio de outra pessoa | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ | ✅ |
| Editar item do cardápio de outra pessoa | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ | ✅ | ✅ |
| Lançar receita/despesa (inclusive parcelada) | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ | ✅ |
| Marcar parcela como paga antes do vencimento | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ | ✅ |
| Ver financeiro (incl. relatório mensal) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Excluir lançamento financeiro   | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ |
| Redefinir senha de outra pessoa | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Alterar papel / excluir outra pessoa | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Adicionar/editar/excluir evento no calendário | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ |
| Encaminhar recado da turma para outras turmas | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Responder mensagem no chat da turma | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Editar a própria mensagem no chat da turma | ❌ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Fixar/desafixar mensagem no chat da turma | ❌ | ❌ | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Criar enquete dentro do chat da turma | ❌ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Criar enquete avulsa (aba "Enquetes") | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Votar em enquete                | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Reagir (👍/❤️) a mensagem no chat da turma | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Consultar conversas privadas antigas (auditoria) | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Criar recado com ciência obrigatória | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Dar ciência num recado recebido | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Confirmar/rejeitar/cancelar reserva da sala (Colônia Z-13) | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |

Solicitar a reserva da sala (Colônia Z-13) não entra na tabela acima porque não exige login nem papel nenhum — é feito pela tela pública, direto no botão da tela de entrada.

Quem sempre pode enviar mensagens no chat: qualquer pessoa que seja membro daquela turma (entrou pelo link de convite ou foi adicionada por quem gerencia a turma).

**Sobre o Gestor**: além das permissões marcadas acima, o Gestor passa automaticamente em qualquer checagem de permissão do sistema (é o "acesso total" que você pediu) — então mesmo que eu esqueça de marcar um ✅ nessa tabela, o Gestor consegue fazer aquilo mesmo assim. Os outros cargos continuam exatamente com o que está marcado.

### Regra das mensagens privadas

- Responsável ↔ Direção (Diretora, Coordenadora Pedagógica, Secretária, Gestor): sempre pode, mesmo sem estarem na mesma turma.
- Responsável ↔ Professora Regente / Professora Auxiliar / Estagiária: só se essa pessoa da equipe estiver na(s) mesma(s) turma(s) que o responsável (ou seja, é professora do filho dela).
- Responsável ↔ Responsável: **nunca permitido.**
- Equipe ↔ Equipe (qualquer combinação de cargos da equipe): sempre pode.

### Apagar mensagens

- Chat da turma: dono da mensagem, professora regente ou qualquer pessoa da direção podem apagar na hora; além disso, **toda mensagem de turma soma 5 dias e é apagada automaticamente para sempre**, mesmo que ninguém peça (veja a seção "🗑️ Retenção de mensagens") — **exceto mensagem fixada (📌)**, que fica isenta dessa limpeza automática e só some se quem a enviou apagar manualmente.
- Conversa privada: só quem enviou pode apagar "para todos" (fica registrado "Mensagem removida"); qualquer participante pode apagar "só para mim" a qualquer mensagem; e **o responsável perde acesso a mensagens com mais de 5 dias** (a outra pessoa e a Direção continuam vendo).
- Fora da retenção automática, a mensagem apagada manualmente não some do banco de dados — ela fica marcada como removida e aparece como "Mensagem removida" para preservar o histórico da conversa.

Achou alguma dessas regras diferente do que sua creche precisa? É só pedir — dá pra ajustar cada linha dessa tabela facilmente no código (`server.js`, no topo, tem as listas `TURMA_MANAGE_ROLES`, `CARDAPIO_ROLES`, `FIN_MANAGE_ROLES` etc.).

## Limitações conhecidas (é um app funcional, mas ainda um primeiro passo)

- Sessões ficam em memória: reiniciar o servidor derruba todo mundo logado. Para produção com mais uso, trocar por um "session store" persistente (ex. `connect-sqlite3`) é recomendado.
- Não há recuperação de senha por e-mail (seria o próximo passo natural).
- Bloqueio de download de fotos/PDFs é "best effort" (explicado acima).

## Número no ícone do app (tela inicial)

O app instalado mostra no ícone a quantidade de pendências (mensagens não lidas das turmas e conversas + recados e enquetes ainda não respondidos), como os outros aplicativos. O número é atualizado pelo app aberto (Badging API) e, com o app fechado, pelas notificações push: o servidor envia o total de cada pessoa no campo `badge` (`getUserBadgeTotal` em `server.js`) e o `sw.js` aplica no ícone. No iPhone exige iOS 16.4+, app adicionado à Tela de Início e notificações permitidas.

## Recados + enquetes na mesma aba, apagar e fixar com prazo

- A aba "Enquetes" foi unida à aba "Recados" (botões "+ Novo recado" e "+ Nova enquete"). Comportamento igual: aparece em tela cheia e só some quando a pessoa dá ciência / vota.
- Direção/Gestor (ou quem criou) pode **apagar** recado ou enquete: some de vez para pais e gestão (confirmações, votos e anexo também são removidos do banco/disco). Recados/enquetes "cancelados" na versão antiga são removidos automaticamente na subida do servidor.
- Fixar mensagem na turma agora pergunta **por quantos dias** (1 a 365, ou sem prazo). Coluna nova `messages.pinned_until` (migração automática). Vencido o prazo, volta à regra normal dos 5 dias.

## Reservas da sala: datas passadas

Reservas cuja data já passou saem das listas "Pendentes" e "Confirmadas" (e da lista pública da Colônia Z-13) e vão para o Histórico, no mesmo estilo cinza das canceladas, com a etiqueta "Realizada" (confirmadas) ou "Expirada" (pendentes que ninguém decidiu). O número da aba só conta pedidos pendentes de datas futuras.

## Agenda mensal da sala (Colônia Z-13)
Tela pública e aba de gestão mostram um calendário do mês (Dom–Sáb) com dias livres (verde), ocupados (vermelho), pendentes (laranja, só na gestão) e passados (cinza). Setas mudam o mês e, ao tocar num dia, aparecem as reservas dele com horários ou "Dia livre". Mudança só no front-end (index.html, app.js, style.css, sw.js).

## Levantamento de uniforme, tênis e mochila
Responsáveis veem uma tela cheia por criança (depois de recados/enquetes): tamanho do uniforme → confirmação de registro → interesse em tênis (com número, aviso de assinar na secretaria) → interesse em mochila (aviso de assinar o termo). Infantil 5A/5B ficam de fora (pelo nome da turma). Aba "Uniformes" (direção/gestor): totais, lista por turma, planilha CSV e botão encerrar/reabrir. Novas tabelas: `uniforme_respostas`, `uniforme_config`.

## Segurança e velocidade
- Tela pública da sala não mostra mais nome/telefone de quem pediu (só data, horário, entidade e tipo).
- Limite de tentativas de login e do código da equipe (8 erros em 15 min bloqueiam por 15 min); senha mínima de 6 caracteres no cadastro.
- Cookie com `sameSite: lax`/`httpOnly`; cabeçalhos de segurança; compressão gzip (`compression`) e índices no banco para deixar o app mais rápido.
- Confirme no Render que `SESSION_SECRET` e `STAFF_CODE` estão definidos (senão valem os padrões públicos do código).

## Visual moderno e aba Recados para todos
- Navegação por barra de ícones embaixo (Turmas, Mensagens, Recados, Cardápio, Calendário e "Mais": Financeiro, Uniformes, Sala, Usuários, Auditoria).
- Cartões arredondados com sombra suave, turmas com ícone colorido, botões e campos mais modernos.
- Aba **Recados** agora aparece para todos: lista recados/enquetes/uniforme ainda não respondidos. As telas obrigatórias ganharam "Responder depois" e o que ficou pendente aparece nessa aba (com número no ícone).

## Equipe que também é responsável por aluno
Quem está numa turma com nome de criança cadastrado aparece como **Responsável** naquela turma (mensagens e lista de participantes), e continua como professora/auxiliar nas outras. Direção/professora define em Participantes → "+ aluno". O levantamento de uniforme considera qualquer pessoa com criança cadastrada, não só o papel "Responsável".

## Cadastro de famílias em lote
Aba Mais → **Famílias** (direção/gestor): escolha a turma, cole do Excel (Criança, Nascimento, Telefone, Responsável) ou anexe CSV. Cria conta (login = telefone, senha inicial = data de nascimento ddmmaaaa, troca obrigatória no 1º acesso), coloca na turma com o nome da criança e mostra um botão **WhatsApp** com a mensagem pronta (link + passo a passo Android/iPhone).
