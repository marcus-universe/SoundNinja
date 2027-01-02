; The texts of the installer, in the languages of the app. Windows picks the
; one of the user; English where there is none. Those of NSIS and Tauri (for
; the folder, an older version, WebView2) come with their own translations.
; No double quotes in a text: it would end the string it is put into.

!macro Say NAME EN DE ES FR JA ZH
 LangString ${NAME} ${LANG_ENGLISH} "${EN}"
 LangString ${NAME} ${LANG_GERMAN} "${DE}"
 LangString ${NAME} ${LANG_SPANISH} "${ES}"
 LangString ${NAME} ${LANG_FRENCH} "${FR}"
 LangString ${NAME} ${LANG_JAPANESE} "${JA}"
 LangString ${NAME} ${LANG_SIMPCHINESE} "${ZH}"
!macroend

!insertmacro Say uiVersion "Version ${VERSION}" "Version ${VERSION}" "Versión ${VERSION}" "Version ${VERSION}" "バージョン ${VERSION}" "版本 ${VERSION}"
!insertmacro Say uiNext "Next" "Weiter" "Siguiente" "Suivant" "次へ" "下一步"
!insertmacro Say uiBack "Back" "Zurück" "Atrás" "Retour" "戻る" "上一步"
!insertmacro Say uiCancel "Cancel" "Abbrechen" "Cancelar" "Annuler" "キャンセル" "取消"
!insertmacro Say uiAgree "I agree" "Annehmen" "Acepto" "J’accepte" "同意する" "我接受"
!insertmacro Say uiInstall "Install" "Installieren" "Instalar" "Installer" "インストール" "安装"
!insertmacro Say uiSkip "Skip" "Überspringen" "Omitir" "Ignorer" "スキップ" "跳过"
!insertmacro Say uiFinish "Finish" "Fertig" "Terminar" "Terminer" "完了" "完成"
!insertmacro Say uiUninstall "Uninstall" "Deinstallieren" "Desinstalar" "Désinstaller" "削除" "卸载"

!insertmacro Say stepWelcome "Welcome" "Willkommen" "Bienvenida" "Bienvenue" "ようこそ" "欢迎"
!insertmacro Say stepLicense "License" "Lizenz" "Licencia" "Licence" "ライセンス" "许可协议"
!insertmacro Say stepFolder "Folder" "Ordner" "Carpeta" "Dossier" "フォルダー" "文件夹"
!insertmacro Say stepModels "AI models" "KI-Modelle" "Modelos de IA" "Modèles d’IA" "AI モデル" "AI 模型"
!insertmacro Say stepInstall "Installation" "Installation" "Instalación" "Installation" "インストール" "安装"
!insertmacro Say stepDone "Done" "Fertig" "Listo" "Terminé" "完了" "完成"

!insertmacro Say welcomeTitle "Welcome to Sound Ninja" "Willkommen bei Sound Ninja" "Te damos la bienvenida" "Bienvenue dans Sound Ninja" "Sound Ninja へようこそ" "欢迎使用 Sound Ninja"
!insertmacro Say welcomeSub "The open source soundboard." "Das Open-Source-Soundboard." "La mesa de sonidos de código abierto." "La table de sons open source." "オープンソースのサウンドボード。" "开源音效板。"
!insertmacro Say welcomeText "This installs version ${VERSION} on your computer. Please close Sound Ninja first if it is open." "Hiermit installierst du Version ${VERSION} auf deinem Computer. Bitte schließe Sound Ninja vorher, falls es offen ist." "Se instalará la versión ${VERSION} en tu equipo. Si Sound Ninja está abierto, ciérralo antes." "La version ${VERSION} va être installée sur votre ordinateur. Si Sound Ninja est ouvert, fermez-le d’abord." "バージョン ${VERSION} をこのコンピューターにインストールします。Sound Ninja を開いている場合は、先に閉じてください。" "将在你的电脑上安装版本 ${VERSION}。如果 Sound Ninja 正在运行，请先关闭它。"
!insertmacro Say welcomeLanguage "Language of the app" "Sprache der App" "Idioma de la aplicación" "Langue de l’application" "アプリの言語" "应用语言"
!insertmacro Say welcomeLanguageHint "You can change it later in the settings." "Du kannst sie später in den Einstellungen ändern." "Puedes cambiarlo más tarde en los ajustes." "Vous pourrez la changer plus tard dans les paramètres." "あとで設定から変更できます。" "之后可以在设置中更改。"

!insertmacro Say licenseSub "Sound Ninja is free software. These are its terms." "Sound Ninja ist freie Software. Das sind die Bedingungen." "Sound Ninja es software libre. Estas son sus condiciones." "Sound Ninja est un logiciel libre. Voici ses conditions." "Sound Ninja はフリーソフトウェアです。利用条件は次のとおりです。" "Sound Ninja 是自由软件。以下是其条款。"
!insertmacro Say licenseEnd "To install Sound Ninja, you need to agree to these terms." "Um Sound Ninja zu installieren, musst du diesen Bedingungen zustimmen." "Para instalar Sound Ninja tienes que aceptar estas condiciones." "Pour installer Sound Ninja, vous devez accepter ces conditions." "Sound Ninja をインストールするには、この条件への同意が必要です。" "安装 Sound Ninja 需要接受这些条款。"

!insertmacro Say folderTitle "Choose a folder" "Ordner wählen" "Elige una carpeta" "Choisir un dossier" "フォルダーを選ぶ" "选择文件夹"
!insertmacro Say folderSub "This is where Sound Ninja goes." "Hier kommt Sound Ninja hin." "Aquí se instalará Sound Ninja." "C’est là que Sound Ninja sera installé." "ここに Sound Ninja をインストールします。" "Sound Ninja 将安装到这里。"
!insertmacro Say folderText "The suggested folder fits most computers. Your projects stay when you update." "Der vorgeschlagene Ordner passt meistens. Deine Projekte bleiben bei einem Update erhalten." "La carpeta propuesta suele ser la adecuada. Tus proyectos se conservan al actualizar." "Le dossier proposé convient dans la plupart des cas. Vos projets sont conservés lors d’une mise à jour." "通常は表示されているフォルダーのままで問題ありません。アップデートしてもプロジェクトは残ります。" "建议的文件夹适合大多数情况。更新时会保留你的项目。"

!insertmacro Say modelsTitle "Add AI models?" "KI-Modelle dazu?" "¿Añadir modelos de IA?" "Ajouter des modèles d’IA ?" "AI モデルを追加しますか？" "要添加 AI 模型吗？"
!insertmacro Say modelsSub "Optional. They run on your computer only; nothing you record is sent anywhere. The settings offer them later, too." "Freiwillig. Sie laufen nur auf deinem Computer, keine Aufnahme wird verschickt. Du findest sie auch später in den Einstellungen." "Opcional. Funcionan solo en tu equipo; no se envía ninguna grabación. También están más tarde en los ajustes." "Facultatif. Ils tournent uniquement sur votre ordinateur, aucun enregistrement n’est envoyé. Ils restent proposés dans les paramètres." "任意です。このコンピューター内だけで動作し、録音は送信されません。あとで設定からも追加できます。" "可选。模型只在你的电脑上运行，不会上传任何录音。之后也可以在设置中添加。"
!insertmacro Say modelsLicense "License:" "Lizenz:" "Licencia:" "Licence :" "ライセンス:" "许可证："
!insertmacro Say modelsSize "$1 MB" "$1 MB" "$1 MB" "$1 Mo" "$1 MB" "$1 MB"
!insertmacro Say modelsInstalled "Installed" "Installiert" "Instalado" "Installé" "導入済み" "已安装"
!insertmacro Say modelsNotYourLanguage "Does not know the language you chose." "Kann die gewählte Sprache nicht." "No conoce el idioma elegido." "Ne connaît pas la langue choisie." "選択した言語には対応していません。" "不支持所选语言。"
!insertmacro Say modelsNone "Nothing selected, nothing is downloaded." "Nichts ausgewählt, es wird nichts heruntergeladen." "Nada seleccionado, no se descargará nada." "Aucune sélection, rien ne sera téléchargé." "選択なし。何もダウンロードしません。" "未选择，不会下载任何内容。"
!insertmacro Say modelsSum "Selected: $0 MB. The download from Hugging Face starts after the installation." "Ausgewählt: $0 MB. Der Download von Hugging Face startet nach der Installation." "Seleccionado: $0 MB. La descarga desde Hugging Face empieza después de la instalación." "Sélection : $0 Mo. Le téléchargement depuis Hugging Face commence après l’installation." "選択: $0 MB。インストール後に Hugging Face からダウンロードします。" "已选择：$0 MB。安装完成后将从 Hugging Face 下载。"

!insertmacro Say stemsName "Stem separation" "Stem-Trennung" "Separación de pistas" "Séparation des pistes" "ステム分離" "音轨分离"
!insertmacro Say stemsRoformer "Splits vocals and music. Best quality, takes longer." "Trennt Gesang und Musik. Beste Qualität, dauert länger." "Separa voz y música. La mejor calidad, tarda más." "Sépare voix et musique. Meilleure qualité, plus lent." "ボーカルと音楽を分けます。最高の品質ですが、時間がかかります。" "分离人声和音乐。质量最佳，耗时较长。"
!insertmacro Say stemsDemucs "Splits vocals and music. Much faster. Not for commercial use." "Trennt Gesang und Musik. Viel schneller. Nicht für kommerzielle Nutzung." "Separa voz y música. Mucho más rápido. No para uso comercial." "Sépare voix et musique. Bien plus rapide. Pas d’usage commercial." "ボーカルと音楽を分けます。とても高速です。商用利用はできません。" "分离人声和音乐。速度快得多。不可用于商业用途。"
!insertmacro Say speechName "Voice search" "Sprachsuche" "Búsqueda por voz" "Recherche vocale" "音声検索" "语音搜索"
!insertmacro Say speechSmall "Fast and accurate." "Schnell und genau." "Rápido y preciso." "Rapide et précis." "速くて正確です。" "快速且准确。"
!insertmacro Say speechTiny "The fastest. For weak computers." "Am schnellsten. Für schwache Computer." "El más rápido. Para equipos poco potentes." "Le plus rapide. Pour les ordinateurs peu puissants." "最も高速。性能の低いコンピューター向けです。" "速度最快。适合性能较弱的电脑。"
!insertmacro Say speechWhisper "Knows every language. Slow on weak computers." "Kann jede Sprache. Langsam auf schwachen Computern." "Conoce todos los idiomas. Lento en equipos poco potentes." "Connaît toutes les langues. Lent sur les ordinateurs peu puissants." "すべての言語に対応。性能の低いコンピューターでは遅くなります。" "支持所有语言。在性能较弱的电脑上较慢。"

!insertmacro Say installSub "This takes a moment." "Das dauert einen Moment." "Tardará un momento." "Cela prend un instant." "しばらくお待ちください。" "请稍候。"
!insertmacro Say loadTitle "Downloading models" "Modelle werden geladen" "Descargando modelos" "Téléchargement des modèles" "モデルをダウンロード中" "正在下载模型"
!insertmacro Say loadSub "Sound Ninja itself is installed. If you skip this, the settings offer the download later." "Sound Ninja selbst ist installiert. Wenn du überspringst, bieten die Einstellungen den Download später an." "Sound Ninja ya está instalado. Si lo omites, podrás descargarlos más tarde en los ajustes." "Sound Ninja est déjà installé. Si vous ignorez cette étape, les paramètres proposent le téléchargement plus tard." "Sound Ninja 本体はインストール済みです。スキップしても、あとで設定からダウンロードできます。" "Sound Ninja 已安装完成。如果跳过，之后可以在设置中下载。"
!insertmacro Say loadWaiting "Waiting" "Wartet" "En espera" "En attente" "待機中" "等待中"
!insertmacro Say loadDone "Installed" "Installiert" "Instalado" "Installé" "導入済み" "已安装"
!insertmacro Say loadFailed "Failed" "Fehlgeschlagen" "Error" "Échec" "失敗" "失败"
!insertmacro Say loadProblem "Not every model could be downloaded. Check your internet connection. You can try again in the settings of the app." "Nicht jedes Modell ließ sich laden. Prüfe deine Internetverbindung. In den Einstellungen der App kannst du es erneut versuchen." "No se pudieron descargar todos los modelos. Comprueba tu conexión a internet. Puedes volver a intentarlo en los ajustes de la aplicación." "Certains modèles n’ont pas pu être téléchargés. Vérifiez votre connexion internet. Vous pourrez réessayer dans les paramètres de l’application." "一部のモデルをダウンロードできませんでした。インターネット接続を確認してください。アプリの設定からもう一度試せます。" "部分模型下载失败。请检查网络连接。你可以在应用设置中重试。"

!insertmacro Say doneTitle "Sound Ninja is ready" "Sound Ninja ist bereit" "Sound Ninja está listo" "Sound Ninja est prêt" "Sound Ninja の準備ができました" "Sound Ninja 已就绪"
!insertmacro Say doneSub "The installation is complete." "Die Installation ist abgeschlossen." "La instalación ha terminado." "L’installation est terminée." "インストールが完了しました。" "安装已完成。"
!insertmacro Say doneRun "Start Sound Ninja" "Sound Ninja starten" "Abrir Sound Ninja" "Lancer Sound Ninja" "Sound Ninja を起動する" "启动 Sound Ninja"
!insertmacro Say doneShortcut "Create a desktop shortcut" "Verknüpfung auf dem Desktop anlegen" "Crear un acceso directo en el escritorio" "Créer un raccourci sur le bureau" "デスクトップにショートカットを作成する" "创建桌面快捷方式"

!insertmacro Say unTitle "Uninstall Sound Ninja" "Sound Ninja deinstallieren" "Desinstalar Sound Ninja" "Désinstaller Sound Ninja" "Sound Ninja を削除" "卸载 Sound Ninja"
!insertmacro Say unSub "Removes the app from this computer." "Entfernt die App von diesem Computer." "Quita la aplicación de este equipo." "Supprime l’application de cet ordinateur." "このコンピューターからアプリを削除します。" "从此电脑中移除应用。"
!insertmacro Say unFolder "It is installed in this folder:" "Sie ist in diesem Ordner installiert:" "Está instalada en esta carpeta:" "Elle est installée dans ce dossier :" "インストール先のフォルダー:" "安装文件夹："
!insertmacro Say unData "Delete settings and AI models, too" "Auch Einstellungen und KI-Modelle löschen" "Borrar también los ajustes y los modelos de IA" "Supprimer aussi les paramètres et les modèles d’IA" "設定と AI モデルも削除する" "同时删除设置和 AI 模型"
!insertmacro Say unDoneSub "Your projects are still where you saved them." "Deine Projekte liegen weiterhin dort, wo du sie gespeichert hast." "Tus proyectos siguen donde los guardaste." "Vos projets se trouvent toujours là où vous les avez enregistrés." "プロジェクトは保存した場所に残っています。" "你的项目仍保存在原来的位置。"
!insertmacro Say unDone "Sound Ninja was removed" "Sound Ninja wurde entfernt" "Sound Ninja se ha quitado" "Sound Ninja a été supprimé" "Sound Ninja を削除しました" "Sound Ninja 已移除"
