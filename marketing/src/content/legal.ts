/**
 * /terms, /privacy, /cookies — counsel-reviewed copy delivered 2026-04-27.
 *
 * Each section's body is rendered as a sequence of paragraphs. Bullet
 * lists in the source document are flattened into newline-prefixed items
 * inside a single paragraph; if a future revision needs richer structure
 * (lists, tables, sub-headings), extend the schema rather than smuggling
 * markup into strings.
 *
 * Counsel-supplied values for governing law, arbitration, payment
 * processor, server location, and retention were filled in on
 * 2026-04-27. If counsel revises any of these, update the value here
 * and bump entity.effectiveDate.
 */

export const entity = {
  name: 'Stryda, Inc',
  jurisdiction: 'Delaware',
  legalEmail: 'admin@stryda.ai',
  privacyEmail: 'admin@stryda.ai',
  phone: '(+1) 310 902 6282',
  address: {
    line1: '2108 Berkeley Way, Apt 1204',
    line2: 'Berkeley, CA 94704',
    line3: 'United States',
  },
  website: 'https://stryda.ai',
  effectiveDate: 'April 27, 2026',
} as const;

// Retained for backwards-compat with existing pages. The pre-launch
// draft banner no longer renders because effectiveDate is set; the
// constant stays exported in case we need a future review banner.
export const draftBanner = {
  title: 'Draft — pending counsel review.',
  body:
    'This page is published as a placeholder so the rest of the site can link to it. It is not the final agreement.',
} as const;

/* ───────────────────────────────────────────────────────────────────────
 * /terms
 * ─────────────────────────────────────────────────────────────────────── */

export const termsMeta = {
  title: 'Terms of Use — Stryda',
  description:
    'Terms of Use governing access to and use of Stryda, the AI agent governance and accountability platform operated by Stryda, Inc.',
} as const;

export const termsHero = {
  eyebrow: 'Legal',
  headline: 'Terms of Use.',
  sub:
    'The legally binding agreement between you and Stryda, Inc covering access to and use of our website, products, and services.',
} as const;

export const termsIntro: string[] = [
  'We are Stryda, Inc ("Company," "we," "us," "our").',
  'We operate the website https://stryda.ai (the "Site"), as well as any other related products and services that refer or link to these legal terms (the "Legal Terms") (collectively, the "Services").',
  'Stryda is an AI agent governance and accountability platform. Stryda provides a control and observability layer for AI agents and automated workflows, enabling customers to enforce authorization scopes on agent actions, maintain tamper-evident audit logs of every agent run, route sensitive actions through human-in-the-loop approval workflows, and apply cost caps and budget controls.',
  'You can contact us by phone at (+1) 310 902 6282, email at admin@stryda.ai, or by mail to 2108 Berkeley Way, Apt 1204, Berkeley, CA 94704, United States.',
  'These Legal Terms constitute a legally binding agreement made between you, whether personally or on behalf of an entity ("you"), and Stryda, Inc, concerning your access to and use of the Services. You agree that by accessing the Services, you have read, understood, and agreed to be bound by all of these Legal Terms. IF YOU DO NOT AGREE WITH ALL OF THESE LEGAL TERMS, THEN YOU ARE EXPRESSLY PROHIBITED FROM USING THE SERVICES AND YOU MUST DISCONTINUE USE IMMEDIATELY.',
  'Supplemental terms and conditions or documents that may be posted on the Services from time to time are hereby expressly incorporated herein by reference. We reserve the right, in our sole discretion, to make changes or modifications to these Legal Terms from time to time. We will alert you about any changes by updating the "Last updated" date of these Legal Terms, and you waive any right to receive specific notice of each such change. It is your responsibility to periodically review these Legal Terms to stay informed of updates. You will be subject to, and will be deemed to have been made aware of and to have accepted, the changes in any revised Legal Terms by your continued use of the Services after the date such revised Legal Terms are posted.',
  'We recommend that you print a copy of these Legal Terms for your records.',
];

export const termsSections: { id: string; title: string; body: string[] }[] = [
  {
    id: 'our-services',
    title: '1. Our Services',
    body: [
      'The information provided when using the Services is not intended for distribution to or use by any person or entity in any jurisdiction or country where such distribution or use would be contrary to law or regulation or which would subject us to any registration requirement within such jurisdiction or country. Accordingly, those persons who choose to access the Services from other locations do so on their own initiative and are solely responsible for compliance with local laws, if and to the extent local laws are applicable.',
    ],
  },
  {
    id: 'intellectual-property',
    title: '2. Intellectual Property Rights',
    body: [
      'Our intellectual property. We are the owner or the licensee of all intellectual property rights in our Services, including all source code, databases, functionality, software, website designs, audio, video, text, photographs, and graphics in the Services (collectively, the "Content"), as well as the trademarks, service marks, and logos contained therein (the "Marks").',
      'Our Content and Marks are protected by copyright and trademark laws (and various other intellectual property rights and unfair competition laws) and treaties in the United States and around the world.',
      'The Content and Marks are provided in or through the Services "AS IS" for your personal, non-commercial use or internal business purpose only.',
      'Your use of our Services. Subject to your compliance with these Legal Terms, including the "PROHIBITED ACTIVITIES" section below, we grant you a non-exclusive, non-transferable, revocable license to access the Services and to download or print a copy of any portion of the Content to which you have properly gained access, solely for your personal, non-commercial use or internal business purpose.',
      'Except as set out in this section or elsewhere in our Legal Terms, no part of the Services and no Content or Marks may be copied, reproduced, aggregated, republished, uploaded, posted, publicly displayed, encoded, translated, transmitted, distributed, sold, licensed, or otherwise exploited for any commercial purpose whatsoever, without our express prior written permission.',
      'If you wish to make any use of the Services, Content, or Marks other than as set out in this section or elsewhere in our Legal Terms, please address your request to: admin@stryda.ai. If we ever grant you the permission to post, reproduce, or publicly display any part of our Services or Content, you must identify us as the owners or licensors of the Services, Content, or Marks and ensure that any copyright or proprietary notice appears or is visible on posting, reproducing, or displaying our Content.',
      'We reserve all rights not expressly granted to you in and to the Services, Content, and Marks. Any breach of these Intellectual Property Rights will constitute a material breach of our Legal Terms and your right to use our Services will terminate immediately.',
      'Your submissions. By directly sending us any question, comment, suggestion, idea, feedback, or other information about the Services ("Submissions"), you agree to assign to us all intellectual property rights in such Submission. You agree that we shall own this Submission and be entitled to its unrestricted use and dissemination for any lawful purpose, commercial or otherwise, without acknowledgment or compensation to you.',
      'You are responsible for what you post or upload. By sending us Submissions through any part of the Services you confirm that you have read and agree with our "PROHIBITED ACTIVITIES" and will not post, send, publish, upload, or transmit through the Services any Submission that is illegal, harassing, hateful, harmful, defamatory, obscene, bullying, abusive, discriminatory, threatening to any person or group, sexually explicit, false, inaccurate, deceitful, or misleading; to the extent permissible by applicable law, waive any and all moral rights to any such Submission; warrant that any such Submission are original to you or that you have the necessary rights and licenses to submit such Submissions and that you have full authority to grant us the above-mentioned rights in relation to your Submissions; and warrant and represent that your Submissions do not constitute confidential information.',
      'You are solely responsible for your Submissions and you expressly agree to reimburse us for any and all losses that we may suffer because of your breach of (a) this section, (b) any third party’s intellectual property rights, or (c) applicable law.',
    ],
  },
  {
    id: 'user-representations',
    title: '3. User Representations',
    body: [
      'By using the Services, you represent and warrant that: (1) all registration information you submit will be true, accurate, current, and complete; (2) you will maintain the accuracy of such information and promptly update such registration information as necessary; (3) you have the legal capacity and you agree to comply with these Legal Terms; (4) you are not a minor in the jurisdiction in which you reside; (5) you will not access the Services through automated or non-human means, whether through a bot, script or otherwise; (6) you will not use the Services for any illegal or unauthorized purpose; and (7) your use of the Services will not violate any applicable law or regulation.',
      'If you provide any information that is untrue, inaccurate, not current, or incomplete, we have the right to suspend or terminate your account and refuse any and all current or future use of the Services (or any portion thereof).',
    ],
  },
  {
    id: 'user-registration',
    title: '4. User Registration',
    body: [
      'You may be required to register to use the Services. You agree to keep your password confidential and will be responsible for all use of your account and password. We reserve the right to remove, reclaim, or change a username you select if we determine, in our sole discretion, that such username is inappropriate, obscene, or otherwise objectionable.',
    ],
  },
  {
    id: 'purchases-and-payment',
    title: '5. Purchases and Payment',
    body: [
      'You agree to provide current, complete, and accurate purchase and account information for all purchases made via the Services. You further agree to promptly update account and payment information, including email address, payment method, and payment card expiration date, so that we can complete your transactions and contact you as needed. Sales tax will be added to the price of purchases as deemed required by us. We may change prices at any time. All payments shall be in U.S. Dollars (USD).',
      'You agree to pay all charges at the prices then in effect for your purchases and any applicable shipping fees, and you authorize us to charge your chosen payment provider for any such amounts upon placing your order. We reserve the right to correct any errors or mistakes in pricing, even if we have already requested or received payment.',
      'We reserve the right to refuse any order placed through the Services. We may, in our sole discretion, limit or cancel quantities purchased per person, per household, or per order. These restrictions may include orders placed by or under the same customer account, the same payment method, and/or orders that use the same billing or shipping address. We reserve the right to limit or prohibit orders that, in our sole judgment, appear to be placed by dealers, resellers, or distributors.',
    ],
  },
  {
    id: 'subscriptions',
    title: '6. Subscriptions',
    body: [
      'Free Trial. We offer a 14-day free trial to new users who register with the Services. The account will not be charged and the subscription will be suspended until upgraded to a paid version at the end of the free trial.',
      'Cancellation. You can cancel your subscription at any time by logging into your account. Your cancellation will take effect at the end of the current paid term. If you have any questions or are unsatisfied with our Services, please email us at admin@stryda.ai.',
      'Fee Changes. We may, from time to time, make changes to the subscription fee and will communicate any price changes to you in accordance with applicable law.',
    ],
  },
  {
    id: 'prohibited-activities',
    title: '7. Prohibited Activities',
    body: [
      'You may not access or use the Services for any purpose other than that for which we make the Services available. The Services may not be used in connection with any commercial endeavors except those that are specifically endorsed or approved by us. As a user of the Services, you agree not to:',
      'Systematically retrieve data or other content from the Services to create or compile, directly or indirectly, a collection, compilation, database, or directory without written permission from us.',
      'Trick, defraud, or mislead us and other users, especially in any attempt to learn sensitive account information such as user passwords.',
      'Circumvent, disable, or otherwise interfere with security-related features of the Services, including features that prevent or restrict the use or copying of any Content or enforce limitations on the use of the Services and/or the Content contained therein.',
      'Disparage, tarnish, or otherwise harm, in our opinion, us and/or the Services.',
      'Use any information obtained from the Services in order to harass, abuse, or harm another person.',
      'Make improper use of our support services or submit false reports of abuse or misconduct.',
      'Use the Services in a manner inconsistent with any applicable laws or regulations.',
      'Engage in unauthorized framing of or linking to the Services.',
      'Upload or transmit (or attempt to upload or to transmit) viruses, Trojan horses, or other material, including excessive use of capital letters and spamming (continuous posting of repetitive text), that interferes with any party’s uninterrupted use and enjoyment of the Services or modifies, impairs, disrupts, alters, or interferes with the use, features, functions, operation, or maintenance of the Services.',
      'Engage in any automated use of the system, such as using scripts to send comments or messages, or using any data mining, robots, or similar data gathering and extraction tools.',
      'Delete the copyright or other proprietary rights notice from any Content.',
      'Attempt to impersonate another user or person or use the username of another user.',
      'Upload or transmit (or attempt to upload or to transmit) any material that acts as a passive or active information collection or transmission mechanism, including without limitation, clear graphics interchange formats ("gifs"), 1×1 pixels, web bugs, cookies, or other similar devices (sometimes referred to as "spyware" or "passive collection mechanisms" or "pcms").',
      'Interfere with, disrupt, or create an undue burden on the Services or the networks or services connected to the Services.',
      'Harass, annoy, intimidate, or threaten any of our employees or agents engaged in providing any portion of the Services to you.',
      'Attempt to bypass any measures of the Services designed to prevent or restrict access to the Services, or any portion of the Services.',
      'Copy or adapt the Services’ software, including but not limited to Flash, PHP, HTML, JavaScript, or other code.',
      'Except as permitted by applicable law, decipher, decompile, disassemble, or reverse engineer any of the software comprising or in any way making up a part of the Services.',
      'Except as may be the result of standard search engine or Internet browser usage, use, launch, develop, or distribute any automated system, including without limitation, any spider, robot, cheat utility, scraper, or offline reader that accesses the Services, or use or launch any unauthorized script or other software.',
      'Use a buying agent or purchasing agent to make purchases on the Services.',
      'Make any unauthorized use of the Services, including collecting usernames and/or email addresses of users by electronic or other means for the purpose of sending unsolicited email, or creating user accounts by automated means or under false pretenses.',
      'Use the Services as part of any effort to compete with us or otherwise use the Services and/or the Content for any revenue-generating endeavor or commercial enterprise.',
    ],
  },
  {
    id: 'user-generated-contributions',
    title: '8. User Generated Contributions',
    body: [
      'The Services does not offer users to submit or post content. We may provide you with the opportunity to create, submit, post, display, transmit, perform, publish, distribute, or broadcast content and materials to us or on the Services, including but not limited to text, writings, video, audio, photographs, graphics, comments, suggestions, or personal information or other material (collectively, "Contributions"). Contributions may be viewable by other users of the Services and through third-party websites. As such, any Contributions you transmit may be treated in accordance with the Services’ Privacy Policy.',
    ],
  },
  {
    id: 'contribution-license',
    title: '9. Contribution License',
    body: [
      'You and Services agree that we may access, store, process, and use any information and personal data that you provide following the terms of the Privacy Policy and your choices (including settings).',
      'By submitting suggestions or other feedback regarding the Services, you agree that we can use and share such feedback for any purpose without compensation to you.',
      'We do not assert any ownership over your Contributions. You retain full ownership of all of your Contributions and any intellectual property rights or other proprietary rights associated with your Contributions. We are not liable for any statements or representations in your Contributions provided by you in any area on the Services. You are solely responsible for your Contributions to the Services and you expressly agree to exonerate us from any and all responsibility and to refrain from any legal action against us regarding your Contributions.',
    ],
  },
  {
    id: 'services-management',
    title: '10. Services Management',
    body: [
      'We reserve the right, but not the obligation, to: (1) monitor the Services for violations of these Legal Terms; (2) take appropriate legal action against anyone who, in our sole discretion, violates the law or these Legal Terms, including without limitation, reporting such user to law enforcement authorities; (3) in our sole discretion and without limitation, refuse, restrict access to, limit the availability of, or disable (to the extent technologically feasible) any of your Contributions or any portion thereof; (4) in our sole discretion and without limitation, notice, or liability, to remove from the Services or otherwise disable all files and content that are excessive in size or are in any way burdensome to our systems; and (5) otherwise manage the Services in a manner designed to protect our rights and property and to facilitate the proper functioning of the Services.',
    ],
  },
  {
    id: 'privacy-policy',
    title: '11. Privacy Policy',
    body: [
      'We care about data privacy and security. Please review our Privacy Policy at /privacy. By using the Services, you agree to be bound by our Privacy Policy, which is incorporated into these Legal Terms. Please be advised the Services are hosted in the United States. If you access the Services from any other region of the world with laws or other requirements governing personal data collection, use, or disclosure that differ from applicable laws in the United States, then through your continued use of the Services, you are transferring your data to the United States, and you expressly consent to have your data transferred to and processed in the United States.',
    ],
  },
  {
    id: 'term-and-termination',
    title: '12. Term and Termination',
    body: [
      'These Legal Terms shall remain in full force and effect while you use the Services. WITHOUT LIMITING ANY OTHER PROVISION OF THESE LEGAL TERMS, WE RESERVE THE RIGHT TO, IN OUR SOLE DISCRETION AND WITHOUT NOTICE OR LIABILITY, DENY ACCESS TO AND USE OF THE SERVICES (INCLUDING BLOCKING CERTAIN IP ADDRESSES), TO ANY PERSON FOR ANY REASON OR FOR NO REASON, INCLUDING WITHOUT LIMITATION FOR BREACH OF ANY REPRESENTATION, WARRANTY, OR COVENANT CONTAINED IN THESE LEGAL TERMS OR OF ANY APPLICABLE LAW OR REGULATION. WE MAY TERMINATE YOUR USE OR PARTICIPATION IN THE SERVICES OR DELETE YOUR ACCOUNT AND ANY CONTENT OR INFORMATION THAT YOU POSTED AT ANY TIME, WITHOUT WARNING, IN OUR SOLE DISCRETION.',
      'If we terminate or suspend your account for any reason, you are prohibited from registering and creating a new account under your name, a fake or borrowed name, or the name of any third party, even if you may be acting on behalf of the third party. In addition to terminating or suspending your account, we reserve the right to take appropriate legal action, including without limitation pursuing civil, criminal, and injunctive redress.',
    ],
  },
  {
    id: 'modifications-and-interruptions',
    title: '13. Modifications and Interruptions',
    body: [
      'We reserve the right to change, modify, or remove the contents of the Services at any time or for any reason at our sole discretion without notice. However, we have no obligation to update any information on our Services. We will not be liable to you or any third party for any modification, price change, suspension, or discontinuance of the Services.',
      'We cannot guarantee the Services will be available at all times. We may experience hardware, software, or other problems or need to perform maintenance related to the Services, resulting in interruptions, delays, or errors. We reserve the right to change, revise, update, suspend, discontinue, or otherwise modify the Services at any time or for any reason without notice to you. You agree that we have no liability whatsoever for any loss, damage, or inconvenience caused by your inability to access or use the Services during any downtime or discontinuance of the Services. Nothing in these Legal Terms will be construed to obligate us to maintain and support the Services or to supply any corrections, updates, or releases in connection therewith.',
    ],
  },
  {
    id: 'governing-law',
    title: '14. Governing Law',
    body: [
      'These Legal Terms shall be governed by and defined following the laws of the State of Delaware, United States, without regard to its conflict-of-laws principles. Stryda, Inc and yourself irrevocably consent that the state and federal courts located in Delaware shall have exclusive jurisdiction to resolve any dispute which may arise in connection with these Legal Terms.',
    ],
  },
  {
    id: 'dispute-resolution',
    title: '15. Dispute Resolution',
    body: [
      'Informal Negotiations. To expedite resolution and control the cost of any dispute, controversy, or claim related to these Legal Terms (each a "Dispute" and collectively, the "Disputes") brought by either you or us (individually, a "Party" and collectively, the "Parties"), the Parties agree to first attempt to negotiate any Dispute (except those Disputes expressly provided below) informally for at least thirty (30) days before initiating arbitration. Such informal negotiations commence upon written notice from one Party to the other Party.',
      'Binding Arbitration. Any dispute arising out of or in connection with these Legal Terms, including any question regarding its existence, validity, or termination, shall be referred to and finally resolved by binding arbitration administered by the American Arbitration Association ("AAA") under its Commercial Arbitration Rules then in effect, which Rules are deemed to be incorporated by reference into this clause. The number of arbitrators shall be one (1). The seat, or legal place, of arbitration shall be Wilmington, Delaware, United States. The language of the proceedings shall be English. The governing law of these Legal Terms shall be the substantive law of the State of Delaware, United States.',
      'Restrictions. The Parties agree that any arbitration shall be limited to the Dispute between the Parties individually. To the full extent permitted by law, (a) no arbitration shall be joined with any other proceeding; (b) there is no right or authority for any Dispute to be arbitrated on a class-action basis or to utilize class action procedures; and (c) there is no right or authority for any Dispute to be brought in a purported representative capacity on behalf of the general public or any other persons.',
      'Exceptions to Informal Negotiations and Arbitration. The Parties agree that the following Disputes are not subject to the above provisions concerning informal negotiations binding arbitration: (a) any Disputes seeking to enforce or protect, or concerning the validity of, any of the intellectual property rights of a Party; (b) any Dispute related to, or arising from, allegations of theft, piracy, invasion of privacy, or unauthorized use; and (c) any claim for injunctive relief. If this provision is found to be illegal or unenforceable, then neither Party will elect to arbitrate any Dispute falling within that portion of this provision found to be illegal or unenforceable and such Dispute shall be decided by a court of competent jurisdiction within the courts listed for jurisdiction above, and the Parties agree to submit to the personal jurisdiction of that court.',
    ],
  },
  {
    id: 'corrections',
    title: '16. Corrections',
    body: [
      'There may be information on the Services that contains typographical errors, inaccuracies, or omissions, including descriptions, pricing, availability, and various other information. We reserve the right to correct any errors, inaccuracies, or omissions and to change or update the information on the Services at any time, without prior notice.',
    ],
  },
  {
    id: 'disclaimer',
    title: '17. Disclaimer',
    body: [
      'THE SERVICES ARE PROVIDED ON AN AS-IS AND AS-AVAILABLE BASIS. YOU AGREE THAT YOUR USE OF THE SERVICES WILL BE AT YOUR SOLE RISK. TO THE FULLEST EXTENT PERMITTED BY LAW, WE DISCLAIM ALL WARRANTIES, EXPRESS OR IMPLIED, IN CONNECTION WITH THE SERVICES AND YOUR USE THEREOF, INCLUDING, WITHOUT LIMITATION, THE IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT. WE MAKE NO WARRANTIES OR REPRESENTATIONS ABOUT THE ACCURACY OR COMPLETENESS OF THE SERVICES’ CONTENT OR THE CONTENT OF ANY WEBSITES OR MOBILE APPLICATIONS LINKED TO THE SERVICES AND WE WILL ASSUME NO LIABILITY OR RESPONSIBILITY FOR ANY (1) ERRORS, MISTAKES, OR INACCURACIES OF CONTENT AND MATERIALS, (2) PERSONAL INJURY OR PROPERTY DAMAGE, OF ANY NATURE WHATSOEVER, RESULTING FROM YOUR ACCESS TO AND USE OF THE SERVICES, (3) ANY UNAUTHORIZED ACCESS TO OR USE OF OUR SECURE SERVERS AND/OR ANY AND ALL PERSONAL INFORMATION AND/OR FINANCIAL INFORMATION STORED THEREIN, (4) ANY INTERRUPTION OR CESSATION OF TRANSMISSION TO OR FROM THE SERVICES, (5) ANY BUGS, VIRUSES, TROJAN HORSES, OR THE LIKE WHICH MAY BE TRANSMITTED TO OR THROUGH THE SERVICES BY ANY THIRD PARTY, AND/OR (6) ANY ERRORS OR OMISSIONS IN ANY CONTENT AND MATERIALS OR FOR ANY LOSS OR DAMAGE OF ANY KIND INCURRED AS A RESULT OF THE USE OF ANY CONTENT POSTED, TRANSMITTED, OR OTHERWISE MADE AVAILABLE VIA THE SERVICES. WE DO NOT WARRANT, ENDORSE, GUARANTEE, OR ASSUME RESPONSIBILITY FOR ANY PRODUCT OR SERVICE ADVERTISED OR OFFERED BY A THIRD PARTY THROUGH THE SERVICES, ANY HYPERLINKED WEBSITE, OR ANY WEBSITE OR MOBILE APPLICATION FEATURED IN ANY BANNER OR OTHER ADVERTISING, AND WE WILL NOT BE A PARTY TO OR IN ANY WAY BE RESPONSIBLE FOR MONITORING ANY TRANSACTION BETWEEN YOU AND ANY THIRD-PARTY PROVIDERS OF PRODUCTS OR SERVICES. AS WITH THE PURCHASE OF A PRODUCT OR SERVICE THROUGH ANY MEDIUM OR IN ANY ENVIRONMENT, YOU SHOULD USE YOUR BEST JUDGMENT AND EXERCISE CAUTION WHERE APPROPRIATE.',
    ],
  },
  {
    id: 'limitations-of-liability',
    title: '18. Limitations of Liability',
    body: [
      'IN NO EVENT WILL WE OR OUR DIRECTORS, EMPLOYEES, OR AGENTS BE LIABLE TO YOU OR ANY THIRD PARTY FOR ANY DIRECT, INDIRECT, CONSEQUENTIAL, EXEMPLARY, INCIDENTAL, SPECIAL, OR PUNITIVE DAMAGES, INCLUDING LOST PROFIT, LOST REVENUE, LOSS OF DATA, OR OTHER DAMAGES ARISING FROM YOUR USE OF THE SERVICES, EVEN IF WE HAVE BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGES. NOTWITHSTANDING ANYTHING TO THE CONTRARY CONTAINED HEREIN, OUR LIABILITY TO YOU FOR ANY CAUSE WHATSOEVER AND REGARDLESS OF THE FORM OF THE ACTION, WILL AT ALL TIMES BE LIMITED TO THE LESSER OF THE AMOUNT PAID, IF ANY, BY YOU TO US OR US$100.00. CERTAIN US STATE LAWS AND INTERNATIONAL LAWS DO NOT ALLOW LIMITATIONS ON IMPLIED WARRANTIES OR THE EXCLUSION OR LIMITATION OF CERTAIN DAMAGES. IF THESE LAWS APPLY TO YOU, SOME OR ALL OF THE ABOVE DISCLAIMERS OR LIMITATIONS MAY NOT APPLY TO YOU, AND YOU MAY HAVE ADDITIONAL RIGHTS.',
    ],
  },
  {
    id: 'indemnification',
    title: '19. Indemnification',
    body: [
      'You agree to defend, indemnify, and hold us harmless, including our subsidiaries, affiliates, and all of our respective officers, agents, partners, and employees, from and against any loss, damage, liability, claim, or demand, including reasonable attorneys’ fees and expenses, made by any third party due to or arising out of: (1) use of the Services; (2) breach of these Legal Terms; (3) any breach of your representations and warranties set forth in these Legal Terms; (4) your violation of the rights of a third party, including but not limited to intellectual property rights; or (5) any overt harmful act toward any other user of the Services with whom you connected via the Services. Notwithstanding the foregoing, we reserve the right, at your expense, to assume the exclusive defense and control of any matter for which you are required to indemnify us, and you agree to cooperate, at your expense, with our defense of such claims. We will use reasonable efforts to notify you of any such claim, action, or proceeding which is subject to this indemnification upon becoming aware of it.',
    ],
  },
  {
    id: 'user-data',
    title: '20. User Data',
    body: [
      'We will maintain certain data that you transmit to the Services for the purpose of managing the performance of the Services, as well as data relating to your use of the Services. Although we perform regular routine backups of data, you are solely responsible for all data that you transmit or that relates to any activity you have undertaken using the Services. You agree that we shall have no liability to you for any loss or corruption of any such data, and you hereby waive any right of action against us arising from any such loss or corruption of such data.',
    ],
  },
  {
    id: 'electronic-communications',
    title: '21. Electronic Communications, Transactions, and Signatures',
    body: [
      'Visiting the Services, sending us emails, and completing online forms constitute electronic communications. You consent to receive electronic communications, and you agree that all agreements, notices, disclosures, and other communications we provide to you electronically, via email and on the Services, satisfy any legal requirement that such communication be in writing. YOU HEREBY AGREE TO THE USE OF ELECTRONIC SIGNATURES, CONTRACTS, ORDERS, AND OTHER RECORDS, AND TO ELECTRONIC DELIVERY OF NOTICES, POLICIES, AND RECORDS OF TRANSACTIONS INITIATED OR COMPLETED BY US OR VIA THE SERVICES. You hereby waive any rights or requirements under any statutes, regulations, rules, ordinances, or other laws in any jurisdiction which require an original signature or delivery or retention of non-electronic records, or to payments or the granting of credits by any means other than electronic means.',
    ],
  },
  {
    id: 'california-users',
    title: '22. California Users and Residents',
    body: [
      'If any complaint with us is not satisfactorily resolved, you can contact the Complaint Assistance Unit of the Division of Consumer Services of the California Department of Consumer Affairs in writing at 1625 North Market Blvd., Suite N 112, Sacramento, California 95834 or by telephone at (800) 952-5210 or (916) 445-1254.',
    ],
  },
  {
    id: 'miscellaneous',
    title: '23. Miscellaneous',
    body: [
      'These Legal Terms and any policies or operating rules posted by us on the Services or in respect to the Services constitute the entire agreement and understanding between you and us. Our failure to exercise or enforce any right or provision of these Legal Terms shall not operate as a waiver of such right or provision. These Legal Terms operate to the fullest extent permissible by law. We may assign any or all of our rights and obligations to others at any time. We shall not be responsible or liable for any loss, damage, delay, or failure to act caused by any cause beyond our reasonable control. If any provision or part of a provision of these Legal Terms is determined to be unlawful, void, or unenforceable, that provision or part of the provision is deemed severable from these Legal Terms and does not affect the validity and enforceability of any remaining provisions. There is no joint venture, partnership, employment or agency relationship created between you and us as a result of these Legal Terms or use of the Services. You agree that these Legal Terms will not be construed against us by virtue of having drafted them. You hereby waive any and all defenses you may have based on the electronic form of these Legal Terms and the lack of signing by the parties hereto to execute these Legal Terms.',
    ],
  },
  {
    id: 'contact',
    title: '24. Contact Us',
    body: [
      'In order to resolve a complaint regarding the Services or to receive further information regarding use of the Services, please contact us at:',
      'Stryda, Inc',
      '2108 Berkeley Way, Apt 1204',
      'Berkeley, CA 94704',
      'United States',
      'Phone: (+1) 310 902 6282',
      'admin@stryda.ai',
    ],
  },
];

/* ───────────────────────────────────────────────────────────────────────
 * /privacy
 * ─────────────────────────────────────────────────────────────────────── */

export const privacyMeta = {
  title: 'Privacy Policy — Stryda',
  description:
    'Privacy Notice for Stryda, Inc describing how we access, collect, store, use, and share personal information when you use our services.',
} as const;

export const privacyHero = {
  eyebrow: 'Privacy',
  headline: 'Privacy Policy.',
  sub:
    'How and why Stryda, Inc accesses, collects, stores, uses, and shares your personal information when you use our website, products, and services.',
} as const;

export const privacyIntro: string[] = [
  'This Privacy Notice for Stryda, Inc ("we," "us," or "our"), describes how and why we might access, collect, store, use, and/or share ("process") your personal information when you use our services ("Services"), including when you visit our website at https://stryda.ai or any website of ours that links to this Privacy Notice; use Stryda, an AI agent governance and accountability platform that provides a control and observability layer for AI agents and automated workflows, enabling customers to enforce authorization scopes on agent actions, maintain tamper-evident audit logs of every agent run, route sensitive actions through human-in-the-loop approval workflows, and apply cost caps and budget controls; or engage with us in other related ways, including any marketing or events.',
  'Questions or concerns? Reading this Privacy Notice will help you understand your privacy rights and choices. We are responsible for making decisions about how your personal information is processed. If you do not agree with our policies and practices, please do not use our Services.',
];

export const privacySummary: { question: string; answer: string }[] = [
  {
    question: 'What personal information do we process?',
    answer:
      'When you visit, use, or navigate our Services, we may process personal information depending on how you interact with us and the Services, the choices you make, and the products and features you use.',
  },
  {
    question: 'Do we process any sensitive personal information?',
    answer:
      'Some of the information may be considered "special" or "sensitive" in certain jurisdictions, for example your racial or ethnic origins, sexual orientation, and religious beliefs. We do not process sensitive personal information.',
  },
  {
    question: 'Do we collect any information from third parties?',
    answer: 'We do not collect any information from third parties.',
  },
  {
    question: 'How do we process your information?',
    answer:
      'We process your information to provide, improve, and administer our Services, communicate with you, for security and fraud prevention, and to comply with law. We may also process your information for other purposes with your consent. We process your information only when we have a valid legal reason to do so.',
  },
  {
    question: 'In what situations and with which types of parties do we share personal information?',
    answer: 'We may share information in specific situations and with specific categories of third parties.',
  },
  {
    question: 'How do we keep your information safe?',
    answer:
      'We have adequate organizational and technical processes and procedures in place to protect your personal information. However, no electronic transmission over the internet or information storage technology can be guaranteed to be 100% secure, so we cannot promise or guarantee that hackers, cybercriminals, or other unauthorized third parties will not be able to defeat our security and improperly collect, access, steal, or modify your information.',
  },
  {
    question: 'What are your rights?',
    answer:
      'Depending on where you are located geographically, the applicable privacy law may mean you have certain rights regarding your personal information.',
  },
  {
    question: 'How do you exercise your rights?',
    answer:
      'The easiest way to exercise your rights is by submitting a data subject access request, or by contacting us. We will consider and act upon any request in accordance with applicable data protection laws.',
  },
];

export const privacySections: { id: string; title: string; body: string[] }[] = [
  {
    id: 'what-we-collect',
    title: '1. What Information Do We Collect?',
    body: [
      'Personal information you disclose to us. We collect personal information that you provide to us. We collect personal information that you voluntarily provide to us when you register on the Services, express an interest in obtaining information about us or our products and Services, when you participate in activities on the Services, or otherwise when you contact us.',
      'Personal Information Provided by You. The personal information that we collect depends on the context of your interactions with us and the Services, the choices you make, and the products and features you use. The personal information we collect may include the following: names; email addresses; usernames; passwords; billing addresses; contact or authentication data; and job titles.',
      'Sensitive Information. We do not process sensitive information.',
      'Payment Data. We may collect data necessary to process your payment if you choose to make purchases, such as your payment instrument number, and the security code associated with your payment instrument. All payment data is handled and stored by Stripe, Inc. You may find their privacy notice here: https://stripe.com/privacy.',
      'Social Media Login Data. We may provide you with the option to register with us using your existing social media account details, like your Facebook, X, or other social media account. If you choose to register in this way, we will collect certain profile information about you from the social media provider, as described in the section called "How Do We Handle Your Social Logins?" below.',
      'All personal information that you provide to us must be true, complete, and accurate, and you must notify us of any changes to such personal information.',
      'Information automatically collected. Some information — such as your Internet Protocol (IP) address and/or browser and device characteristics — is collected automatically when you visit our Services. This information does not reveal your specific identity (like your name or contact information) but may include device and usage information, such as your IP address, browser and device characteristics, operating system, language preferences, referring URLs, device name, country, location, information about how and when you use our Services, and other technical information. This information is primarily needed to maintain the security and operation of our Services, and for our internal analytics and reporting purposes.',
      'Like many businesses, we also collect information through cookies and similar technologies. The information we collect includes log and usage data (service-related, diagnostic, usage, and performance information), device data (computer, phone, tablet, or other device information), and location data (precise or imprecise device location). You can opt out of allowing us to collect location information either by refusing access to the information or by disabling your Location setting on your device.',
    ],
  },
  {
    id: 'how-we-process',
    title: '2. How Do We Process Your Information?',
    body: [
      'We process your information to provide, improve, and administer our Services, communicate with you, for security and fraud prevention, and to comply with law. We may also process your information for other purposes only with your prior explicit consent.',
      'We process your personal information for a variety of reasons, depending on how you interact with our Services, including: to facilitate account creation and authentication and otherwise manage user accounts; to deliver and facilitate delivery of services to the user; to respond to user inquiries and offer support to users; to send administrative information to you; to fulfill and manage your orders; to request feedback; to send you marketing and promotional communications; to protect our Services; to identify usage trends; to determine the effectiveness of our marketing and promotional campaigns; and to save or protect an individual’s vital interest.',
    ],
  },
  {
    id: 'legal-bases',
    title: '3. What Legal Bases Do We Rely on to Process Your Information?',
    body: [
      'We only process your personal information when we believe it is necessary and we have a valid legal reason (i.e., legal basis) to do so under applicable law, like with your consent, to comply with laws, to provide you with services to enter into or fulfill our contractual obligations, to protect your rights, or to fulfill our legitimate business interests.',
      'If you are located in the EU or UK, the General Data Protection Regulation (GDPR) and UK GDPR require us to explain the valid legal bases we rely on in order to process your personal information. As such, we may rely on the following legal bases: Consent (you can withdraw your consent at any time); Performance of a Contract; Legitimate Interests (such as sending users information about special offers, analyzing how our Services are used, supporting marketing, diagnosing problems, and understanding how users use our products and services); Legal Obligations; and Vital Interests.',
      'If you are located in Canada, we may process your information if you have given us specific permission (i.e., express consent) to use your personal information for a specific purpose, or in situations where your permission can be inferred (i.e., implied consent). You can withdraw your consent at any time. In some exceptional cases, we may be legally permitted under applicable law to process your information without your consent, including for investigations, fraud detection and prevention, business transactions, insurance claims, identifying injured persons, financial-abuse protection, court orders, or where the information is publicly available.',
    ],
  },
  {
    id: 'sharing',
    title: '4. When and With Whom Do We Share Your Personal Information?',
    body: [
      'We may share information in specific situations described in this section and/or with the following categories of third parties.',
      'Vendors, Consultants, and Other Third-Party Service Providers. We may share your data with third-party vendors, service providers, contractors, or agents ("third parties") who perform services for us or on our behalf and require access to such information to do that work. We have contracts in place with our third parties, which are designed to help safeguard your personal information.',
      'The categories of third parties we may share personal information with are: AI Platforms; Cloud Computing Services; Data Analytics Services; Data Storage Service Providers; Payment Processors; Performance Monitoring Tools; Sales & Marketing Tools; User Account Registration & Authentication Services; and Website Hosting Service Providers.',
      'Business Transfers. We may share or transfer your information in connection with, or during negotiations of, any merger, sale of company assets, financing, or acquisition of all or a portion of our business to another company.',
    ],
  },
  {
    id: 'cookies',
    title: '5. Do We Use Cookies and Other Tracking Technologies?',
    body: [
      'We may use cookies and other tracking technologies to collect and store your information. We may use cookies and similar tracking technologies (like web beacons and pixels) to gather information when you interact with our Services. Some online tracking technologies help us maintain the security of our Services and your account, prevent crashes, fix bugs, save your preferences, and assist with basic site functions.',
      'We also permit third parties and service providers to use online tracking technologies on our Services for analytics and advertising, including to help manage and display advertisements, to tailor advertisements to your interests, or to send abandoned shopping cart reminders (depending on your communication preferences). The third parties and service providers use their technology to provide advertising about products and services tailored to your interests which may appear either on our Services or on other websites.',
      'To the extent these online tracking technologies are deemed to be a "sale"/"sharing" (which includes targeted advertising, as defined under the applicable laws) under applicable US state laws, you can opt out of these online tracking technologies by submitting a request as described below under the "United States Residents" section.',
      'Specific information about how we use such technologies and how you can refuse certain cookies is set out in our Cookie Notice at /cookies.',
    ],
  },
  {
    id: 'ai-products',
    title: '6. Do We Offer Artificial Intelligence-Based Products?',
    body: [
      'We offer products, features, or tools powered by artificial intelligence, machine learning, or similar technologies (collectively, "AI Products"). These tools are designed to enhance your experience and provide you with innovative solutions. The terms in this Privacy Notice govern your use of the AI Products within our Services.',
      'Use of AI Technologies. We provide the AI Products through third-party service providers ("AI Service Providers"), including Anthropic and OpenAI. As outlined in this Privacy Notice, your input, output, and personal information will be shared with and processed by these AI Service Providers to enable your use of our AI Products for the purposes outlined in "What Legal Bases Do We Rely on to Process Your Personal Information?" You must not use the AI Products in any way that violates the terms or policies of any AI Service Provider.',
      'Our AI Products are designed for the following functions: AI insights; and AI predictive analytics.',
      'How We Process Your Data Using AI. All personal information processed using our AI Products is handled in line with our Privacy Notice and our agreement with third parties. This ensures high security and safeguards your personal information throughout the process.',
      'How to Opt Out. We believe in giving you the power to decide how your data is used. To opt out, you can contact us using the contact information provided in this Privacy Notice.',
    ],
  },
  {
    id: 'social-logins',
    title: '7. How Do We Handle Your Social Logins?',
    body: [
      'If you choose to register or log in to our Services using a social media account, we may have access to certain information about you. Our Services offer you the ability to register and log in using your third-party social media account details (like your Facebook or X logins). Where you choose to do this, we will receive certain profile information about you from your social media provider. The profile information we receive may vary depending on the social media provider concerned, but will often include your name, email address, friends list, and profile picture, as well as other information you choose to make public on such a social media platform.',
      'We will use the information we receive only for the purposes that are described in this Privacy Notice or that are otherwise made clear to you on the relevant Services. Please note that we do not control, and are not responsible for, other uses of your personal information by your third-party social media provider. We recommend that you review their privacy notice to understand how they collect, use, and share your personal information, and how you can set your privacy preferences on their sites and apps.',
    ],
  },
  {
    id: 'international-transfers',
    title: '8. Is Your Information Transferred Internationally?',
    body: [
      'We may transfer, store, and process your information in countries other than your own. Our servers are located in the United States. Regardless of your location, please be aware that your information may be transferred to, stored by, and processed by us in our facilities in the United States and in the facilities of the third parties with whom we may share your personal information.',
      'If you are a resident in the European Economic Area (EEA), United Kingdom (UK), or Switzerland, then these countries may not necessarily have data protection laws or other similar laws as comprehensive as those in your country. However, we will take all necessary measures to protect your personal information in accordance with this Privacy Notice and applicable law.',
    ],
  },
  {
    id: 'retention',
    title: '9. How Long Do We Keep Your Information?',
    body: [
      'We keep your information for as long as necessary to fulfill the purposes outlined in this Privacy Notice unless otherwise required by law. We will only keep your personal information for as long as it is necessary for the purposes set out in this Privacy Notice, unless a longer retention period is required or permitted by law (such as tax, accounting, or other legal requirements). No purpose in this notice will require us keeping your personal information for longer than 24 months past the end of your account.',
      'When we have no ongoing legitimate business need to process your personal information, we will either delete or anonymize such information, or, if this is not possible (for example, because your personal information has been stored in backup archives), then we will securely store your personal information and isolate it from any further processing until deletion is possible.',
    ],
  },
  {
    id: 'security',
    title: '10. How Do We Keep Your Information Safe?',
    body: [
      'We aim to protect your personal information through a system of organizational and technical security measures. We have implemented appropriate and reasonable technical and organizational security measures designed to protect the security of any personal information we process. However, despite our safeguards and efforts to secure your information, no electronic transmission over the Internet or information storage technology can be guaranteed to be 100% secure, so we cannot promise or guarantee that hackers, cybercriminals, or other unauthorized third parties will not be able to defeat our security and improperly collect, access, steal, or modify your information. Although we will do our best to protect your personal information, transmission of personal information to and from our Services is at your own risk. You should only access the Services within a secure environment.',
    ],
  },
  {
    id: 'minors',
    title: '11. Do We Collect Information From Minors?',
    body: [
      'We do not knowingly collect data from or market to children under 18 years of age or the equivalent age as specified by law in your jurisdiction. We do not knowingly collect, solicit data from, or market to children under 18 years of age or the equivalent age as specified by law in your jurisdiction, nor do we knowingly sell such personal information.',
      'By using the Services, you represent that you are at least 18 or the equivalent age as specified by law in your jurisdiction or that you are the parent or guardian of such a minor and consent to such minor dependent’s use of the Services. If we learn that personal information from users less than 18 years of age or the equivalent age as specified by law in your jurisdiction has been collected, we will deactivate the account and take reasonable measures to promptly delete such data from our records. If you become aware of any data we may have collected from children under age 18 or the equivalent age as specified by law in your jurisdiction, please contact us at admin@stryda.ai.',
    ],
  },
  {
    id: 'rights',
    title: '12. What Are Your Privacy Rights?',
    body: [
      'Depending on your state of residence in the US or in some regions, such as the European Economic Area (EEA), United Kingdom (UK), Switzerland, and Canada, you have rights that allow you greater access to and control over your personal information. You may review, change, or terminate your account at any time, depending on your country, province, or state of residence.',
      'In some regions (like the EEA, UK, Switzerland, and Canada), you have certain rights under applicable data protection laws. These may include the right to request access and obtain a copy of your personal information; to request rectification or erasure; to restrict the processing of your personal information; if applicable, to data portability; and not to be subject to automated decision-making. If a decision that produces legal or similarly significant effects is made solely by automated means, we will inform you, explain the main factors, and offer a simple way to request human review. In certain circumstances, you may also have the right to object to the processing of your personal information.',
      'If you are located in the EEA or UK and you believe we are unlawfully processing your personal information, you also have the right to complain to your Member State data protection authority or UK data protection authority. If you are located in Switzerland, you may contact the Federal Data Protection and Information Commissioner.',
      'Withdrawing your consent. If we are relying on your consent to process your personal information, which may be express and/or implied consent depending on the applicable law, you have the right to withdraw your consent at any time. However, please note that this will not affect the lawfulness of the processing before its withdrawal nor, when applicable law allows, will it affect the processing of your personal information conducted in reliance on lawful processing grounds other than consent.',
      'Opting out of marketing and promotional communications. You can unsubscribe from our marketing and promotional communications at any time by clicking on the unsubscribe link in the emails that we send, or by contacting us. You will then be removed from the marketing lists. However, we may still communicate with you — for example, to send you service-related messages that are necessary for the administration and use of your account, to respond to service requests, or for other non-marketing purposes.',
      'Account Information. If you would at any time like to review or change the information in your account or terminate your account, you can log in to your account settings and update your user account. Upon your request to terminate your account, we will deactivate or delete your account and information from our active databases. However, we may retain some information in our files to prevent fraud, troubleshoot problems, assist with any investigations, enforce our legal terms and/or comply with applicable legal requirements.',
      'Cookies and similar technologies. Most Web browsers are set to accept cookies by default. If you prefer, you can usually choose to set your browser to remove cookies and to reject cookies. If you choose to remove cookies or reject cookies, this could affect certain features or services of our Services.',
    ],
  },
  {
    id: 'do-not-track',
    title: '13. Controls for Do-Not-Track Features',
    body: [
      'Most web browsers and some mobile operating systems and mobile applications include a Do-Not-Track ("DNT") feature or setting you can activate to signal your privacy preference not to have data about your online browsing activities monitored and collected. At this stage, no uniform technology standard for recognizing and implementing DNT signals has been finalized. As such, we do not currently respond to DNT browser signals or any other mechanism that automatically communicates your choice not to be tracked online. If a standard for online tracking is adopted that we must follow in the future, we will inform you about that practice in a revised version of this Privacy Notice.',
      'California law requires us to let you know how we respond to web browser DNT signals. Because there currently is not an industry or legal standard for recognizing or honoring DNT signals, we do not respond to them at this time.',
    ],
  },
  {
    id: 'us-residents',
    title: '14. Do United States Residents Have Specific Privacy Rights?',
    body: [
      'If you are a resident of California, Colorado, Connecticut, Delaware, Florida, Indiana, Iowa, Kentucky, Maryland, Minnesota, Montana, Nebraska, New Hampshire, New Jersey, Oregon, Rhode Island, Tennessee, Texas, Utah, or Virginia, you may have the right to request access to and receive details about the personal information we maintain about you and how we have processed it, correct inaccuracies, get a copy of, or delete your personal information. You may also have the right to withdraw your consent to our processing of your personal information. These rights may be limited in some circumstances by applicable law.',
      'Categories of Personal Information We Collect. We have not collected categories A through L (Identifiers; California Customer Records; Protected classification characteristics; Commercial information; Biometric information; Internet activity; Geolocation; Audio/electronic information; Professional or employment-related information; Education information; Inferences; or Sensitive personal information) from third-party sources in the past twelve (12) months.',
      'We may also collect other personal information outside of these categories through instances where you interact with us in person, online, or by phone or mail in the context of: receiving help through our customer support channels; participation in customer surveys or contests; and facilitation in the delivery of our Services and to respond to your inquiries.',
      'Will your information be shared with anyone else? We may disclose your personal information with our service providers pursuant to a written contract between us and each service provider. We may use your personal information for our own business purposes, such as for undertaking internal research for technological development and demonstration. This is not considered to be "selling" of your personal information. We have not sold or shared any personal information to third parties for a business or commercial purpose in the preceding twelve (12) months.',
      'Your Rights. You have rights under certain US state data protection laws. However, these rights are not absolute, and in certain cases, we may decline your request as permitted by law. These rights include: the right to know whether or not we are processing your personal data; the right to access your personal data; the right to correct inaccuracies in your personal data; the right to request the deletion of your personal data; the right to obtain a copy of the personal data you previously shared with us; the right to non-discrimination for exercising your rights; and the right to opt out of the processing of your personal data if it is used for targeted advertising, the sale of personal data, or profiling in furtherance of decisions that produce legal or similarly significant effects.',
      'Depending upon the state where you live, you may also have the right to access the categories of personal data being processed (as permitted under Minnesota law), the right to obtain a list of categories of third parties to which we have disclosed personal data (as permitted under California, Delaware, and Maryland law), the right to obtain a list of specific third parties to which we have disclosed personal data (as permitted under Minnesota and Oregon law), the right to obtain a list of third parties to which we have sold personal data (as permitted under Connecticut law), the right to review, understand, question, and correct how personal data has been profiled (as permitted under Connecticut and Minnesota law), the right to limit use and disclosure of sensitive personal data (as permitted under California law), and the right to opt out of the collection of sensitive data and personal data collected through the operation of a voice or facial recognition feature (as permitted under Florida law).',
      'How to Exercise Your Rights. To exercise these rights, you can contact us by submitting a data subject access request, by emailing us at admin@stryda.ai, or by referring to the contact details at the bottom of this document. Under certain US state data protection laws, you can designate an authorized agent to make a request on your behalf. We may deny a request from an authorized agent that does not submit proof that they have been validly authorized to act on your behalf in accordance with applicable laws.',
      'Request Verification. Upon receiving your request, we will need to verify your identity to determine you are the same person about whom we have the information in our system. We will only use personal information provided in your request to verify your identity or authority to make the request. However, if we cannot verify your identity from the information already maintained by us, we may request that you provide additional information for the purposes of verifying your identity and for security or fraud-prevention purposes.',
      'Appeals. Under certain US state data protection laws, if we decline to take action regarding your request, you may appeal our decision by emailing us at admin@stryda.ai. We will inform you in writing of any action taken or not taken in response to the appeal, including a written explanation of the reasons for the decisions. If your appeal is denied, you may submit a complaint to your state attorney general.',
      'California "Shine The Light" Law. California Civil Code Section 1798.83, also known as the "Shine The Light" law, permits our users who are California residents to request and obtain from us, once a year and free of charge, information about categories of personal information (if any) we disclosed to third parties for direct marketing purposes and the names and addresses of all third parties with which we shared personal information in the immediately preceding calendar year. If you are a California resident and would like to make such a request, please submit your request in writing to us using the contact details in this notice.',
    ],
  },
  {
    id: 'updates',
    title: '15. Do We Make Updates to This Notice?',
    body: [
      'Yes, we will update this notice as necessary to stay compliant with relevant laws. The updated version will be indicated by an updated "Revised" date at the top of this Privacy Notice. If we make material changes to this Privacy Notice, we may notify you either by prominently posting a notice of such changes or by directly sending you a notification. We encourage you to review this Privacy Notice frequently to be informed of how we are protecting your information.',
    ],
  },
  {
    id: 'contact',
    title: '16. How Can You Contact Us About This Notice?',
    body: [
      'If you have questions or comments about this notice, you may contact us by post at:',
      'Stryda, Inc',
      '2108 Berkeley Way, Apt 1204',
      'Berkeley, CA 94704',
      'United States',
    ],
  },
  {
    id: 'review-update-delete',
    title: '17. How Can You Review, Update, or Delete the Data We Collect From You?',
    body: [
      'Based on the applicable laws of your country or state of residence in the US, you may have the right to request access to the personal information we collect from you, details about how we have processed it, correct inaccuracies, or delete your personal information. You may also have the right to withdraw your consent to our processing of your personal information. These rights may be limited in some circumstances by applicable law. To request to review, update, or delete your personal information, please fill out and submit a data subject access request.',
    ],
  },
];

/* ───────────────────────────────────────────────────────────────────────
 * /cookies
 * ─────────────────────────────────────────────────────────────────────── */

export const cookiesMeta = {
  title: 'Cookie Policy — Stryda',
  description:
    'How Stryda, Inc uses cookies and similar tracking technologies on https://stryda.ai, and how you can control them.',
} as const;

export const cookiesHero = {
  eyebrow: 'Cookies',
  headline: 'Cookie Policy.',
  sub:
    'How Stryda, Inc uses cookies and similar technologies to recognize you when you visit our website, and how you can control them.',
} as const;

export const cookiesIntro: string[] = [
  'This Cookie Policy explains how Stryda, Inc ("Company," "we," "us," and "our") uses cookies and similar technologies to recognize you when you visit our website at https://stryda.ai ("Website"). It explains what these technologies are and why we use them, as well as your rights to control our use of them.',
  'In some cases we may use cookies to collect personal information, or that becomes personal information if we combine it with other information.',
];

export const cookiesSections: { id: string; title: string; body: string[] }[] = [
  {
    id: 'what-are-cookies',
    title: 'What are cookies?',
    body: [
      'Cookies are small data files that are placed on your computer or mobile device when you visit a website. Cookies are widely used by website owners in order to make their websites work, or to work more efficiently, as well as to provide reporting information.',
      'Cookies set by the website owner (in this case, Stryda, Inc) are called "first-party cookies." Cookies set by parties other than the website owner are called "third-party cookies." Third-party cookies enable third-party features or functionality to be provided on or through the website (e.g., advertising, interactive content, and analytics). The parties that set these third-party cookies can recognize your computer both when it visits the website in question and also when it visits certain other websites.',
    ],
  },
  {
    id: 'why-we-use',
    title: 'Why do we use cookies?',
    body: [
      'We use first- and third-party cookies for several reasons. Some cookies are required for technical reasons in order for our Website to operate, and we refer to these as "essential" or "strictly necessary" cookies. Other cookies also enable us to track and target the interests of our users to enhance the experience on our Online Properties. Third parties serve cookies through our Website for advertising, analytics, and other purposes. This is described in more detail below.',
    ],
  },
  {
    id: 'how-to-control',
    title: 'How can I control cookies?',
    body: [
      'You have the right to decide whether to accept or reject cookies. You can exercise your cookie rights by setting your preferences in the Cookie Preference Center. The Cookie Preference Center allows you to select which categories of cookies you accept or reject. Essential cookies cannot be rejected as they are strictly necessary to provide you with services.',
      'The Cookie Preference Center can be found in the notification banner and on our Website. If you choose to reject cookies, you may still use our Website though your access to some functionality and areas of our Website may be restricted. You may also set or amend your web browser controls to accept or refuse cookies.',
      'The specific types of first- and third-party cookies served through our Website and the purposes they perform are described in the table maintained by us (please note that the specific cookies served may vary depending on the specific Online Properties you visit).',
    ],
  },
  {
    id: 'browser-controls',
    title: 'How can I control cookies on my browser?',
    body: [
      'As the means by which you can refuse cookies through your web browser controls vary from browser to browser, you should visit your browser’s help menu for more information. The following is information about how to manage cookies on the most popular browsers: Chrome, Internet Explorer, Firefox, Safari, Edge, and Opera.',
      'In addition, most advertising networks offer you a way to opt out of targeted advertising. If you would like to find out more information, please visit the Digital Advertising Alliance, the Digital Advertising Alliance of Canada, or the European Interactive Digital Advertising Alliance.',
    ],
  },
  {
    id: 'other-tracking',
    title: 'What about other tracking technologies, like web beacons?',
    body: [
      'Cookies are not the only way to recognize or track visitors to a website. We may use other, similar technologies from time to time, like web beacons (sometimes called "tracking pixels" or "clear gifs"). These are tiny graphics files that contain a unique identifier that enables us to recognize when someone has visited our Website or opened an email including them. This allows us, for example, to monitor the traffic patterns of users from one page within a website to another, to deliver or communicate with cookies, to understand whether you have come to the website from an online advertisement displayed on a third-party website, to improve site performance, and to measure the success of email marketing campaigns. In many instances, these technologies are reliant on cookies to function properly, and so declining cookies will impair their functioning.',
    ],
  },
  {
    id: 'flash-cookies',
    title: 'Do you use Flash cookies or Local Shared Objects?',
    body: [
      'Websites may also use so-called "Flash Cookies" (also known as Local Shared Objects or "LSOs") to, among other things, collect and store information about your use of our services, fraud prevention, and for other site operations.',
      'If you do not want Flash Cookies stored on your computer, you can adjust the settings of your Flash player to block Flash Cookies storage using the tools contained in the Website Storage Settings Panel. You can also control Flash Cookies by going to the Global Storage Settings Panel and following the instructions (which may include instructions that explain, for example, how to delete existing Flash Cookies, how to prevent Flash LSOs from being placed on your computer without your being asked, and (for Flash Player 8 and later) how to block Flash Cookies that are not being delivered by the operator of the page you are on at the time).',
      'Please note that setting the Flash Player to restrict or limit acceptance of Flash Cookies may reduce or impede the functionality of some Flash applications, including, potentially, Flash applications used in connection with our services or online content.',
    ],
  },
  {
    id: 'targeted-advertising',
    title: 'Do you serve targeted advertising?',
    body: [
      'Third parties may serve cookies on your computer or mobile device to serve advertising through our Website. These companies may use information about your visits to this and other websites in order to provide relevant advertisements about goods and services that you may be interested in. They may also employ technology that is used to measure the effectiveness of advertisements. They can accomplish this by using cookies or web beacons to collect information about your visits to this and other sites in order to provide relevant advertisements about goods and services of potential interest to you. The information collected through this process does not enable us or them to identify your name, contact details, or other details that directly identify you unless you choose to provide these.',
    ],
  },
  {
    id: 'updates',
    title: 'How often will you update this Cookie Policy?',
    body: [
      'We may update this Cookie Policy from time to time in order to reflect, for example, changes to the cookies we use or for other operational, legal, or regulatory reasons. Please therefore revisit this Cookie Policy regularly to stay informed about our use of cookies and related technologies.',
      'The date at the top of this Cookie Policy indicates when it was last updated.',
    ],
  },
  {
    id: 'contact',
    title: 'Where can I get further information?',
    body: [
      'If you have any questions about our use of cookies or other technologies, please email us at admin@stryda.ai or by post to:',
      'Stryda, Inc',
      '2108 Berkeley Way, Apt 1204',
      'Berkeley, CA 94704',
      'United States',
      'Phone: (+1) 310 902 6282',
    ],
  },
];
