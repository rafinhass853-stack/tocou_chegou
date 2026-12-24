# Tocou, Chegou

Sistema independente de gestão de entregas com portal administrativo, portal de estabelecimentos e aplicativo de entregadores adultos habilitados.

## Arquitetura
- Web: React, Vite, React Router, Firebase Authentication e consultas Firestore limitadas por perfil.
- Mobile: Expo / React Native, sessão persistente, ofertas, aceite, status, histórico e presença opcional em primeiro plano.
- Backend: Cloud Functions callable (Node 22), Admin SDK, permissões emitidas no servidor, transações, identificadores de operação e valores financeiros em centavos.
- Coleções novas: `acessos`, `entregas`, `ofertas`, `lancamentos`, `presencas`, `identificadores`, `auditoria`. Cadastros existentes permanecem em `estabelecimentos` e `motoboys`. `corridas`, `movimentos` e `usuarios` antigos são legado somente para consulta administrativa.

## Rodar localmente
Use Node.js 22 e Java 21.
```sh
npm ci
npm ci --prefix functions
npm ci --prefix mobile
npm test
npm run test:integration
npm run build
npm run dev
```
Mobile: `cd mobile && npx expo start`. Validar bundle: `npx expo export --platform android`. Gerar um novo APK/AAB com EAS conforme sua conta; usuários do app antigo precisam atualizar. Não há deploy mobile automatizado neste workflow.

## Publicação e pré-requisitos
O workflow de main valida testes e build web, exporta o bundle Android e somente após sucesso tenta publicar o backend, regras/índices e Hosting. Requer plano Firebase que permita Cloud Functions, APIs necessárias habilitadas e conta de serviço com permissões de deploy, IAM, Firestore e Firebase Authentication. Revise custos e quotas. O pré-requisito de implantação habilita a Cloud Billing API para consultar o estado do faturamento, mas nunca muda plano, conta de cobrança ou orçamento. Se o faturamento não estiver ativo, interrompe a publicação. A política de retenção de imagens de compilação das funções é de 30 dias (Artifact Registry, us-central1); não afeta documentos Firestore ou arquivos Storage. Segredos GitHub:
- `FIREBASE_SERVICE_ACCOUNT`: credencial de publicação (não versionar);
- `GOOGLE_MAPS_API_KEY`: chave de navegador, restrita aos domínios e à Maps JavaScript API;
- `ROUTES_API_KEY` (opcional): **chave separada de servidor**, restrita à Routes API. Se ausente ou indisponível, novas entregas ficam aguardando cotação administrativa.
- Variável `BOOTSTRAP_ADMIN_EMAIL`: e-mail da conta administrativa existente; se omitida, o workflow utiliza a conta administrativa anterior do projeto. Bootstrap único, por UID e claim administrativa; sem promoção por e-mail no cliente ou regras. Faça logout/login após o deploy. Não crie uma nova conta com o e-mail antigo para tentar recuperar o acesso: use o Firebase Console autorizado.

## Transição segura de dados existentes (importante)
1. Antes de liberar operações reais, mantenha uma cópia de segurança via ferramentas administrativas do Firebase. O deploy não apaga cadastros, corridas históricas ou movimentos históricos.
2. As antigas contas não recebem permissões automaticamente. Revise cada cadastro. Para estabelecimentos, use CPF/CNPJ numérico válido como login e defina senha individual no painel; e-mail é contato opcional. Para lojas com acesso por e-mail já vinculado, use Migrar login: cria uma nova conta Firebase Auth dedicada ao documento e desativa o vínculo anterior; o ID do estabelecimento, o saldo e o histórico permanecem. Motoboys adultos habilitados continuam utilizando e-mail real, com convite individual ou senha definida pelo ADM. Não há adoção de contas Firebase existentes por e-mail. Se houver conflito, revise o vínculo no console autorizado.
3. No primeiro deploy, as tarifas antigas válidas são convertidas em centavos. Tarifas inválidas interrompem o bootstrap. Cadastros antigos mantêm o saldo anterior para conferência; o saldo novo só começa após conciliação expressa pelo administrador, porque a contabilidade antiga não era transacional.
4. Em Estabelecimentos, compare o saldo antigo com os movimentos e selecione Conciliar. Informe valor efetivamente conferido e justificativa. A inicialização pode ser zero, sem alterar o histórico. Em novos registros, saldo inicia em zero.
5. Ações sobre corridas antigas permanecem bloqueadas para evitar dupla cobrança. Conclua ou reconcilie manualmente operações legadas antes de iniciar o novo fluxo.
6. Após regras restritivas, o workflow remove o campo de senha em texto claro `senhaPainel` dos cadastros. Revise/rotacione credenciais que tenham sido reutilizadas; a exclusão não desfaz uma exposição anterior.
7. O Storage está bloqueado por padrão porque não havia fluxo de upload implementado. Antes de introduzir anexos, crie caminhos e regras específicos, validação de tipo/tamanho e retenção.
8. A presença opcional usa apenas posição atual aproximada e compartilhamento voluntário em primeiro plano. O mapa oculta registros com mais de 2 minutos; exclusão TTL é assíncrona. Não há histórico de deslocamento. Configure restrições e políticas de privacidade/retensão adequadas. Use controles somente quando parado.

## Fluxos
- ADM: criar/editar, definir/redefinir senha, migrar login de lojas, convidar motoboys, suspender e reativar cadastros; verificar elegibilidade; configuração, mapa, entrega, cotação manual, registro de crédito e conciliação.
- Estabelecimento: login por CPF/CNPJ, solicitação, cotação, confirmação com reserva de saldo, cancelamento antes do aceite e histórico próprio.
- Motoboy: disponibilidade voluntária, oferta sanitizada, aceite atômico, atualização de status, confirmação e repasse contabilizado. A confirmação é declaração operacional, não prova independente de entrega.
- Financeiro: livro-razão imutável via backend, reserva, estorno, taxa e repasse a pagar. Não integra Pix, banco, emissão fiscal ou pagamentos automáticos. Valores de repasse registrados não representam transferências realizadas.

## Qualidade
Testes unitários de CPF/CNPJ, tarifas, saldo e estados; testes de isolamento de regras e integração transacional no emulador. Os indicadores exibem o universo consultado (limitado e paginável nas listas), não totais globais de bases superiores ao limite. Revise limites de uso e proteja main com checks obrigatórios e revisão quando possível. App Check, push notifications, comprovação independente de entrega, conciliação bancária, monitoramento de erros em produção e testes em dispositivos são evoluções posteriores.

## Gestão de senhas
O administrador define uma senha exclusiva de 10 a 128 caracteres ou usa o gerador da interface. Pode exibir/copiar apenas a nova senha em memória antes de fechar a tela; senhas existentes não são consultáveis, nem são armazenadas no Firestore. A redefinição usa o Firebase Authentication, revoga tokens de atualização e registra no documento de acesso um tempo mínimo de autenticação, validado pelas regras e funções (resolução de um segundo). A auditoria guarda somente autor, ação, alvo e horário. Para lojas, o login de documento é convertido localmente em um identificador interno SHA-256 de domínio reservado `.invalid`, sem enviar CPF/CNPJ no identificador de e-mail do Auth. Não utilize o e-mail interno para recuperação: o estabelecimento solicita nova senha à administração. O e-mail de administradores e motoboys continua funcionando como antes. Documentos vinculados não são editáveis nesta tela; uma alteração de identidade requer revisão. Atualmente a validação de CPF/CNPJ aceita os formatos numéricos existentes.
