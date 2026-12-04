# SEOND no Google Apps Script

Este diretório contém uma implantação independente do SEOND para validação com Google Apps Script e Sheets. Ele não substitui nem altera o app React/API LAN nem um Web App já publicado.

## Criar um ambiente de teste

1. Acesse [script.google.com](https://script.google.com) usando uma conta Google corporativa autorizada da Penha S/A e crie um projeto independente de teste.
2. Substitua o conteúdo de `Code.gs` pelo arquivo deste diretório. Crie um arquivo HTML chamado `Index` (sem extensão) e copie o conteúdo de `Index.html`.
3. No editor, selecione `setupSeond` e execute uma vez. Revise as permissões solicitadas e aceite-as somente se estiver usando o projeto corporativo de teste.
4. Confirme que a execução criou a planilha `SEOND - Dados de Produção` e uma pasta `SEOND - Backups` no Drive da conta que instalou o projeto. A planilha contém os cadastros iniciais; revise máquinas, setores e operadores antes do uso.
5. Publique em **Implantar > Nova implantação > App da Web**. Para o ambiente corporativo, restrinja o acesso às contas do domínio corporativo. Não publique para qualquer pessoa.
6. Abra a URL de teste com uma conta operacional corporativa. Confirme que a identificação do e-mail é exibida e que um usuário sem privilégio administrativo não vê os cadastros administrativos.

### Teste isolado com conta pessoal

É possível validar a interface fora da rede da empresa com uma conta Gmail, mas use um projeto Apps Script e uma planilha exclusivos de teste, sem dados reais.

1. Crie o projeto e execute `setupSeond()` estando conectado à conta Google que usará no teste. Isso configura o domínio de teste como `gmail.com` e concede perfil administrativo a essa conta.
2. Crie uma implantação de teste em **Implantar > Nova implantação > App da Web**. Selecione **Executar como: usuário que acessa o app** e, se sua conta permitir, **Quem pode acessar: qualquer pessoa com uma Conta do Google**.
3. Abra a URL com essa mesma conta e autorize o acesso solicitado pelo Google. Faça os testes com essa conta e dados fictícios; não compartilhe a planilha com outras contas para simular operadores, pois o backend executado como visitante precisaria de acesso direto à planilha.
4. Se a conta pessoal não puder criar implantações com essas opções, a política do Google pode impedir o teste. Não altere para acesso anônimo nem enfraqueça a verificação de identidade para contornar isso.

As opções da implantação pessoal são somente para teste descartável. Na implantação da Penha, mantenha acesso limitado ao domínio corporativo e valide a identidade com contas da empresa. Não reutilize a planilha ou o projeto pessoal para operação corporativa.

### Se o cadastro de máquina não salvar

- A versão atual da interface mostra **“Enviando cadastro ao servidor…”** e mantém a mensagem de falha visível no formulário.
- Se clicar e esse estado não aparecer, atualize o arquivo `Index.html` no editor Apps Script, salve e publique uma **Nova versão**; alterações locais ou salvas no editor não mudam uma implantação existente automaticamente.
- Se aparecer uma falha, abra **Apps Script > Execuções**, selecione a execução `mutate` mais recente e confira a mensagem. Ao executar como usuário que acessa, confirme que essa é a mesma conta que executou `setupSeond()` e tem acesso à planilha de teste.

### Identidade e permissões

O backend depende de `Session.getActiveUser().getEmail()` e falha fechado se o Google não fornecer o e-mail. A opção de execução e as políticas do Workspace podem afetar essa identidade. Teste com contas reais da empresa antes de carregar dados; se o e-mail ficar vazio ou incorreto, interrompa a implantação e peça à administração do Workspace que valide a configuração. Não contorne esse controle nem compartilhe a planilha de dados com os operadores para “fazer funcionar”.

O primeiro administrador é a conta que executa `setupSeond`. O domínio autorizado também é derivado dessa conta. Portanto, execute a configuração inicial com a conta corporativa correta, não com uma conta pessoal.

## Testes de aceitação antes de qualquer migração

- Abra turnos em duas máquinas diferentes em navegadores ou computadores diferentes; ambos devem permanecer ativos.
- Tente abrir um segundo turno para a mesma máquina; o servidor deve rejeitar a duplicação.
- Registre uma ocorrência e confirme que ela aparece após atualizar a página em outro computador.
- Encerre um turno e confira cálculo, histórico e exportação CSV.
- Teste um operador sem privilégio administrativo e confirme que as ações de cadastro/importação são recusadas também pelo servidor.
- Cadastre dois usuários e duas máquinas para testar ações concorrentes. As gravações são serializadas pelo `LockService`.
- Use **Ativar backup diário no Drive** e confirme que o backup foi criado na pasta privada do instalador.

Não use este piloto para operação oficial até concluir os testes com TI/administradores do Workspace, principalmente a identidade, o compartilhamento e a retenção dos dados.

## Migração do histórico

1. Preserve o Web App atual e o banco SQLite. Faça uma cópia de segurança independente antes de exportar.
2. No app atual, use **Relatórios > Baixar backup JSON** para obter um arquivo compatível com a prévia de importação. O importador não lê diretamente um arquivo `.sqlite3`.
3. No ambiente Apps Script de teste, abra **Cadastros > Migrar histórico**, selecione o JSON e clique **Validar arquivo**. Revise quantidade, datas e exemplos antes de importar.
4. Importe apenas depois de confirmar a prévia. IDs já existentes são ignorados; o histórico original não é apagado.
5. Compare totais e amostras entre origem e destino. Não troque a URL distribuída nem encerre a implantação antiga até a validação de ponta a ponta e a aprovação da empresa.

## Limites do piloto

O Sheets serve como armazenamento simples para um fluxo de baixo volume, não como banco transacional de alta escala. Apps Script e Google Sheets têm cotas e limites de execução. Faça backups, acompanhe crescimento e erros, e reavalie a arquitetura se o número de máquinas, eventos ou usuários crescer significativamente.
